const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const { formatChildLabel } = require('../utils/childNameFormatter');
const mongoose = require('mongoose');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const Payment = require('../models/zone4_finance/Payment');
const InvoiceAdjustment = require('../models/zone4_finance/InvoiceAdjustment');
const TuitionRefundRequest = require('../models/zone4_finance/TuitionRefundRequest');
const Notification = require('../models/zone1_system/Notification');
const User = require('../models/zone1_system/User');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const OperatingExpense = require('../models/zone4_finance/OperatingExpense');
const OperatingExpenseRequest = require('../models/zone4_finance/OperatingExpenseRequest');
const { getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { canAccessStudent, isParent, isValidStudentId } = require('../services/studentAccessService');
const { isValidObjectId } = require('../utils/idValidation');
const { buildVietnameseSearchRegex } = require('../utils/vietnameseSearch');
const { recordPayment } = require('../services/paymentTransactionService');
const { runStudentTransaction } = require('../services/studentCoreService');
const { lockOpenPeriod, fromPeriod } = require('../services/accountingPeriodService');
const { assertTenantContext, buildTenantFilter, resolveTenantContext } = require('../services/tenantFilterService');
const {
    findCampusInTenant,
    recordMatchesCampus,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');

const { escapeRegex } = require('../utils/controllerError');
const PERIOD_PATTERN = /^(0[1-9]|1[0-2])-20\d{2}$/;
const parseMoney = (value, field) => {
    if (value !== null && value !== undefined && typeof value === 'object') {
        const error = new Error(`${field} không đúng định dạng số`); error.statusCode = 400; throw error;
    }
    const amount = Number(value ?? 0);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount))) {
        const error = new Error(`${field} phải là số không âm hợp lệ`); error.statusCode = 400; throw error;
    }
    return Math.round(amount);
};
const validateAdditionalItems = (rawItems) => {
    if (rawItems === undefined || rawItems === null) return [];
    if (!Array.isArray(rawItems) || rawItems.length > 20) {
        const error = new Error('Danh sách khoản thu thêm không hợp lệ (tối đa 20 khoản)'); error.statusCode = 400; throw error;
    }
    return rawItems.map((item, index) => {
        const name = String(item?.name || '').trim();
        if (!name || name.length > 120) {
            const error = new Error(`Tên khoản thu thứ ${index + 1} phải có từ 1 đến 120 ký tự`); error.statusCode = 422; throw error;
        }
        const amount = Number(item?.amount);
        if (!Number.isSafeInteger(amount) || amount <= 0) {
            const error = new Error(`Số tiền của khoản “${name}” phải là số nguyên VND lớn hơn 0`); error.statusCode = 422; throw error;
        }
        return { name, amount };
    });
};
const validateInvoiceInput = (rawInput = {}) => {
    const { period, tuitionBase, mealFee, busFee, extraFee, discount, dueDate, additionalItems } = rawInput || {};
    if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) {
        const error = new Error('Kỳ thu phải có dạng MM-YYYY'); error.statusCode = 400; throw error;
    }
    const amounts = {
        tuitionBase: parseMoney(tuitionBase, 'Học phí chính'),
        mealFee: parseMoney(mealFee, 'Tiền ăn'),
        busFee: parseMoney(busFee, 'Tiền xe'),
        extraFee: parseMoney(extraFee, 'Khoản thu khác'),
        discount: parseMoney(discount, 'Giảm trừ')
    };
    if (dueDate === null || dueDate === undefined || dueDate === '' || typeof dueDate === 'boolean' || (typeof dueDate === 'object' && !(dueDate instanceof Date))) {
        const error = new Error('Hạn thanh toán không hợp lệ'); error.statusCode = 400; throw error;
    }
    if (typeof dueDate === 'string') {
        const trimmedDue = dueDate.trim();
        if (!trimmedDue) {
            const error = new Error('Hạn thanh toán không hợp lệ'); error.statusCode = 400; throw error;
        }
        const datePrefixMatch = /^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/.exec(trimmedDue);
        if (datePrefixMatch && !isValidWorkDate(datePrefixMatch[1])) {
            const error = new Error('Hạn thanh toán không phải ngày lịch hợp lệ (YYYY-MM-DD)'); error.statusCode = 400; throw error;
        }
    }
    const due = new Date(dueDate);
    if (Number.isNaN(due.getTime())) { const error = new Error('Hạn thanh toán không hợp lệ'); error.statusCode = 400; throw error; }
    const normalizedAdditionalItems = validateAdditionalItems(additionalItems);
    const additionalTotal = normalizedAdditionalItems.reduce((sum, item) => sum + item.amount, 0);
    const totalAmount = amounts.tuitionBase + amounts.mealFee + amounts.busFee + amounts.extraFee + additionalTotal - amounts.discount;
    if (totalAmount < 0) { const error = new Error('Giảm trừ không được lớn hơn tổng khoản thu'); error.statusCode = 422; throw error; }
    return { ...amounts, additionalItems: normalizedAdditionalItems, totalAmount, dueDate: due };
};

const STANDARD_MEAL_DAYS_PER_MONTH = 22;

/**
 * Tính khấu trừ tiền ăn bán trú tự động từ số ngày nghỉ có phép (`absent_permission`) của tháng đối chiếu (mặc định tháng liền trước).
 * Hỗ trợ Kế toán cấu hình:
 * - `deductPriorMeal` (bật/tắt khấu trừ tự động, mặc định `true`)
 * - `creditPeriod` (`MM-YYYY`, mặc định tháng liền trước của kỳ thu)
 * - `dailyMealCreditRate` (đơn giá hoàn trả tiền ăn / ngày nghỉ có phép, mặc định `baseMealFee / 22`)
 */
const computePriorMonthMealCredits = async (studentIds, period, baseMealFee, tenantFilter, options = {}) => {
    const byStudentId = new Map();
    const { deductPriorMeal = true, creditPeriod = '', dailyMealCreditRate } = options || {};

    if (deductPriorMeal === false || !studentIds?.length || !(baseMealFee > 0) || !PERIOD_PATTERN.test(String(period || ''))) {
        return { prevPeriodLabel: '', dailyMealRate: 0, byStudentId };
    }

    let targetMonth;
    let targetYear;
    if (creditPeriod && PERIOD_PATTERN.test(String(creditPeriod).trim())) {
        const [cMm, cYyyy] = String(creditPeriod).trim().split('-');
        targetMonth = Number(cMm);
        targetYear = Number(cYyyy);
    } else {
        const [mmStr, yyyyStr] = String(period).split('-');
        const month = Number(mmStr);
        const year = Number(yyyyStr);
        targetMonth = month === 1 ? 12 : month - 1;
        targetYear = month === 1 ? year - 1 : year;
    }

    const prevPeriodLabel = `${String(targetMonth).padStart(2, '0')}-${targetYear}`;
    const nextOfTargetMonth = targetMonth === 12 ? 1 : targetMonth + 1;
    const nextOfTargetYear = targetMonth === 12 ? targetYear + 1 : targetYear;

    const prevStartKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const prevEndKey = `${nextOfTargetYear}-${String(nextOfTargetMonth).padStart(2, '0')}-01`;
    const prevStart = startOfWorkDate(prevStartKey);
    const prevEnd = startOfWorkDate(prevEndKey);

    const customRate = Number(dailyMealCreditRate);
    const dailyMealRate = Number.isFinite(customRate) && customRate > 0
        ? Math.round(customRate)
        : Math.round(baseMealFee / STANDARD_MEAL_DAYS_PER_MONTH);

    const [rows, studentDocs, approvedCancellations] = await Promise.all([
        StudentAttendance.aggregate([
            {
                $match: {
                    ...tenantFilter,
                    studentId: { $in: studentIds },
                    status: 'absent_permission',
                    $or: [
                        { attendanceDateKey: { $gte: prevStartKey, $lt: prevEndKey } },
                        { attendDate: { $gte: prevStart, $lt: prevEnd } }
                    ]
                }
            },
            {
                $group: {
                    _id: '$studentId',
                    dates: {
                        $addToSet: {
                            $ifNull: [
                                '$attendanceDateKey',
                                { $dateToString: { format: '%Y-%m-%d', date: '$attendDate', timezone: 'Asia/Ho_Chi_Minh' } }
                            ]
                        }
                    }
                }
            }
        ]),
        Student.find({ ...tenantFilter, _id: { $in: studentIds } })
            .select('_id classroomId mealProvisionMode')
            .lean(),
        ClassMealCancellation.find({
            ...tenantFilter,
            status: 'approved',
            billingPolicy: 'refund_to_parent',
            mealCreditWeight: { $gt: 0 },
            targetDateKey: { $gte: prevStartKey, $lt: prevEndKey }
        })
            .select('classroomId targetDateKey scope studentIds mealCreditWeight')
            .lean()
    ]);

    // Loại trừ trẻ tự mang đồ ăn gia đình (`bring_own_meal`) khỏi cả ngày nghỉ có phép lẫn ngày cắt suất lớp
    const bringOwnMealStudentIds = new Set(
        studentDocs
            .filter((s) => s.mealProvisionMode === 'bring_own_meal')
            .map((s) => String(s._id))
    );

    // Bản đồ trọng số khấu trừ theo từng học sinh & từng ngày (chặn trần tối đa 1.0 ngày ăn/ngày để chống trừ trùng với ngày nghỉ có phép)
    const dateWeightsByStudent = new Map();
    const pureAbsentCountByStudent = new Map();

    for (const row of rows) {
        const sid = String(row._id);
        if (bringOwnMealStudentIds.has(sid)) continue;
        const dates = Array.isArray(row.dates) ? row.dates : [];
        if (!dates.length) continue;
        const dateMap = new Map();
        dates.forEach((dKey) => dateMap.set(dKey, 1));
        dateWeightsByStudent.set(sid, dateMap);
        pureAbsentCountByStudent.set(sid, dates.length);
    }

    if (approvedCancellations.length > 0 && studentDocs.length > 0) {
        const studentsByClass = new Map();
        const eligibleStudentSet = new Set();
        studentDocs.forEach((s) => {
            const sid = String(s._id);
            if (bringOwnMealStudentIds.has(sid)) return;
            eligibleStudentSet.add(sid);
            const cid = String(s.classroomId);
            if (!studentsByClass.has(cid)) studentsByClass.set(cid, []);
            studentsByClass.get(cid).push(sid);
        });

        approvedCancellations.forEach((cancelDoc) => {
            const weight = Math.min(1, Math.max(0, Number(cancelDoc.mealCreditWeight) || 0));
            if (!(weight > 0)) return;
            const affectedSids = cancelDoc.scope === 'entire_class'
                ? (studentsByClass.get(String(cancelDoc.classroomId)) || [])
                : (cancelDoc.studentIds || []).map(String).filter((sid) => eligibleStudentSet.has(sid));

            affectedSids.forEach((sid) => {
                if (!dateWeightsByStudent.has(sid)) dateWeightsByStudent.set(sid, new Map());
                const dateMap = dateWeightsByStudent.get(sid);
                const prevWeight = dateMap.get(cancelDoc.targetDateKey) || 0;
                dateMap.set(cancelDoc.targetDateKey, Math.min(1, Math.round((prevWeight + weight) * 100) / 100));
            });
        });
    }

    for (const [sid, dateMap] of dateWeightsByStudent.entries()) {
        const totalWeightedDays = Math.round(
            [...dateMap.values()].reduce((sum, w) => sum + w, 0) * 100
        ) / 100;
        if (totalWeightedDays > 0) {
            const pureAbsentDays = pureAbsentCountByStudent.get(sid) || 0;
            const cancelledMealDays = Math.max(0, Math.round((totalWeightedDays - pureAbsentDays) * 100) / 100);
            const deduction = Math.min(baseMealFee, Math.round(totalWeightedDays * dailyMealRate));
            byStudentId.set(sid, {
                absentDays: totalWeightedDays,
                pureAbsentDays,
                cancelledMealDays,
                deduction
            });
        }
    }

    return { prevPeriodLabel, dailyMealRate, byStudentId };
};

const resolveStudentCreditWithOverride = (studentId, creditMap, overrides = null, maxDeductionCap = Infinity) => {
    const sid = String(studentId);
    const autoCredit = creditMap.get(sid) || null;
    if (overrides && typeof overrides === 'object' && Object.hasOwn(overrides, sid)) {
        const rawOverride = Number(overrides[sid]);
        if (Number.isFinite(rawOverride) && rawOverride >= 0) {
            const applied = Math.min(maxDeductionCap, Math.round(rawOverride));
            return {
                absentDays: autoCredit?.absentDays || 0,
                deduction: applied,
                isOverridden: true
            };
        }
    }
    return autoCredit;
};

const applyStudentMealCreditToInput = (input, baseNote, creditInfo, prevPeriodLabel) => {
    const cleanBaseNote = String(baseNote || '').trim();
    if (!creditInfo || !(creditInfo.deduction > 0)) {
        return { ...input, note: cleanBaseNote };
    }
    const appliedDeduction = Math.min(Math.round(creditInfo.deduction), input.totalAmount);
    if (appliedDeduction <= 0) {
        return { ...input, note: cleanBaseNote };
    }
    const adjustedDiscount = input.discount + appliedDeduction;
    const adjustedTotal = Math.max(0, input.totalAmount - appliedDeduction);
    const creditNote = creditInfo.cancelledMealDays > 0 && creditInfo.pureAbsentDays > 0
        ? `Khấu trừ ${creditInfo.absentDays} ngày ăn (${creditInfo.pureAbsentDays} ngày nghỉ có phép & ${creditInfo.cancelledMealDays} ngày cắt suất lớp) kỳ ${prevPeriodLabel} (-${appliedDeduction.toLocaleString('vi-VN')}đ)`
        : creditInfo.cancelledMealDays > 0
            ? `Khấu trừ ${creditInfo.absentDays} ngày ăn cắt suất liên hoan/ngoại khóa kỳ ${prevPeriodLabel} (-${appliedDeduction.toLocaleString('vi-VN')}đ)`
            : creditInfo.absentDays > 0
                ? `Khấu trừ ${creditInfo.absentDays} ngày ăn nghỉ có phép kỳ ${prevPeriodLabel} (-${appliedDeduction.toLocaleString('vi-VN')}đ)`
                : `Khấu trừ tiền ăn điều chỉnh kỳ ${prevPeriodLabel} (-${appliedDeduction.toLocaleString('vi-VN')}đ)`;
    return {
        ...input,
        discount: adjustedDiscount,
        totalAmount: adjustedTotal,
        note: cleanBaseNote ? `${cleanBaseNote} | ${creditNote}` : creditNote
    };
};
const invoiceScope = async (req, invoice) => {
    if (!invoice) return false;
    assertTenantContext(req);
    const resolved = resolveTenantContext(req);
    if (!resolved.isValid) return false;

    if (resolved.isSaaS) {
        if (!invoice.tenantId || String(invoice.tenantId) !== String(resolved.tenantId)) return false;
    } else {
        if (invoice.tenantId != null) return false;
    }

    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!isParent(req.user)) {
        const campusCtx = getReqCampusContext(req);
        if (!campusCtx.isBranchLocked) return true;
        if (!invoice.classroomId) return false;
        const cls = await Classroom.findOne({ _id: invoice.classroomId, ...tenantFilter })
            .select('campus campusCode')
            .lean();
        return Boolean(cls && recordMatchesCampus(campusCtx.targetCampus, cls.campus, cls.campusCode));
    }
    const student = await Student.findOne({ _id: invoice.studentId, ...tenantFilter }).select('_id tenantId');
    if (!student) return false;
    return canAccessStudent(req.user, student, req);
};

const assertInvoiceClassroomWriteScope = async (req, invoice, tenantFilter, session = null) => {
    const campusCtx = getReqCampusContext(req);
    if (!invoice?.classroomId) {
        if (campusCtx.isBranchLocked) {
            throw Object.assign(new Error('Hóa đơn không thuộc phạm vi phân hiệu của bạn'), {
                statusCode: 403,
                code: 'CAMPUS_ACCESS_FORBIDDEN'
            });
        }
        return;
    }
    const clsQuery = Classroom.findOne({ _id: invoice.classroomId, ...tenantFilter }).select('campus campusCode');
    if (session) clsQuery.session(session);
    const cls = await clsQuery.lean();
    if (!cls && campusCtx.isBranchLocked) {
        throw Object.assign(new Error('Lớp học của hóa đơn không thuộc phạm vi phân hiệu của bạn'), {
            statusCode: 403,
            code: 'CAMPUS_ACCESS_FORBIDDEN'
        });
    }
    if (cls) {
        assertCampusWriteAccess(req, cls.campusCode || cls.campus);
    }
};

const buildCampusMatchCondition = (rawCampus) => {
    const cleanCampus = String(rawCampus || '').trim();
    if (!cleanCampus || cleanCampus.toLowerCase() === 'all') return null;
    if (cleanCampus === 'Cơ sở chính') {
        return {
            $or: [
                { campus: 'Cơ sở chính' },
                { campus: '' },
                { campus: null },
                { campus: { $exists: false } }
            ]
        };
    }
    return { campus: cleanCampus };
};

/**
 * Chuẩn hóa phân trang nguyên dương an toàn (1 <= safePage <= 100000, 1 <= safeLimit <= 200)
 * chống tràn số thực / Infinity truyền xuống MongoDB `.skip()`.
 */
const normalizeSafePagination = (rawPage, rawLimit, defaultLimit = 20) => {
    const parsedPage = Number.parseInt(String(rawPage ?? '1'), 10);
    const parsedLimit = Number.parseInt(String(rawLimit ?? String(defaultLimit)), 10);
    const safePage = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(100000, parsedPage) : 1;
    const safeLimit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? Math.min(200, parsedLimit) : defaultLimit;
    return { safePage, safeLimit };
};

const getFinanceClassrooms = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const targetCampus = resolveEffectiveReadCampus(req);
        const filter = mergeFilterWithCampus(
            { status: 'active', ...tenantFilter },
            buildCampusMongoCondition(targetCampus)
        );
        const data = await Classroom.find(filter)
            .select('_id name fullName ageGroup campus campusCode')
            .sort({ campus: 1, name: 1 })
            .lean();
        return res.json({ success: true, data });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tải danh sách lớp cho kỳ thu' });
    }
};

/**
 * Tra cứu danh sách học sinh đang theo học gọn nhẹ phục vụ Kế toán / Admin lập phiếu thu lẻ
 * mà không mở rộng quyền truy cập hồ sơ y tế chi tiết tại /api/students.
 */
const getFinanceStudents = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const scopedClassIds = req.user?.role !== 'parent'
            ? await getScopedClassroomIds(req, tenantFilter)
            : null;
        const { classroomId, search = '' } = req.query;
        const filter = { status: 'enrolled', ...tenantFilter };
        if (classroomId) {
            if (!isValidObjectId(classroomId)) {
                return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
            }
            if (scopedClassIds !== null && !scopedClassIds.some((id) => String(id) === String(classroomId))) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
            filter.classroomId = classroomId;
        } else if (scopedClassIds !== null) {
            filter.classroomId = { $in: scopedClassIds };
        }
        const cleanSearch = String(search || '').trim();
        if (cleanSearch) {
            const escaped = buildVietnameseSearchRegex(cleanSearch.slice(0, 80));
            if (escaped) {
                filter.$or = [
                    { fullName: { $regex: escaped, $options: 'i' } },
                    { studentCode: { $regex: escaped, $options: 'i' } },
                    { nickname: { $regex: escaped, $options: 'i' } }
                ];
            }
        }
        const data = await Student.find(filter)
            .select('_id studentCode fullName nickname classroomId currentClassName className')
            .sort({ className: 1, fullName: 1 })
            .limit(300)
            .lean();
        return res.json({ success: true, data });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            message: error.statusCode ? error.message : 'Không thể tải danh sách học sinh lập phiếu thu'
        });
    }
};

/**
 * Gửi thông báo phát hành Kỳ thu học phí mới tới tài khoản Phụ huynh liên kết và Ban Giám hiệu.
 * Tách biệt rõ ngữ điệu lịch sự đầu kỳ với thông báo "Nhắc nợ quá hạn".
 */
const dispatchTuitionPeriodNotifications = async ({
    invoices,
    period,
    actorUser,
    tenantId,
    tenantFilter,
    notifyPrincipal = false,
    forceResend = false
}) => {
    const activeInvoices = (invoices || []).filter(
        (inv) => inv && ['unpaid', 'partial'].includes(inv.status) && (Number(inv.totalAmount) - Number(inv.paidAmount || 0)) > 0
    );
    if (!activeInvoices.length) {
        return { invoices: 0, notifications: 0, skippedAlreadySent: 0, unlinkedInvoices: 0 };
    }

    const studentIds = [...new Set(activeInvoices.map((inv) => inv.studentId).filter(Boolean))];
    const [parentUsers, principalUsers] = await Promise.all([
        studentIds.length
            ? User.find({
                role: 'parent',
                status: 'active',
                'parentInfo.studentIds': { $in: studentIds },
                ...tenantFilter
            })
                .select('_id parentInfo.studentIds')
                .lean()
            : [],
        notifyPrincipal
            ? User.find({ role: 'principal', status: 'active', ...tenantFilter }).select('_id').lean()
            : []
    ]);

    const parentsByStudent = new Map();
    for (const parent of parentUsers) {
        for (const sid of parent.parentInfo?.studentIds || []) {
            const key = String(sid);
            if (!parentsByStudent.has(key)) parentsByStudent.set(key, []);
            parentsByStudent.get(key).push(parent);
        }
    }

    const todayKey = getWorkDate();
    const notificationDocs = [];

    for (const inv of activeInvoices) {
        const parents = parentsByStudent.get(String(inv.studentId)) || [];
        const remaining = Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.paidAmount) || 0));
        const dueStr = inv.dueDate ? new Date(inv.dueDate).toLocaleDateString('vi-VN') : '';
        const hasMealCredit = String(inv.note || '').includes('Khấu trừ');
        const dedupScope = forceResend ? `tuition_reissue:${todayKey}` : `tuition_issue:${period}`;

        for (const parent of parents) {
            notificationDocs.push({
                ...(tenantId ? { tenantId } : {}),
                recipientId: parent._id,
                title: `Thông báo học phí kỳ ${period}`,
                message: `Nhà trường gửi phiếu báo học phí kỳ ${period} của ${formatChildLabel(inv.studentName)}: Cần đóng ${remaining.toLocaleString('vi-VN')}đ${hasMealCredit ? ' (đã đối soát khấu trừ tiền ăn kỳ trước)' : ''}${dueStr ? `, hạn nộp ${dueStr}` : ''}.`,
                type: 'finance',
                link: '/parent-portal?tab=finance',
                createdBy: actorUser?._id,
                deduplicationKey: `${dedupScope}:${inv._id}:${parent._id}`,
                metadata: { invoiceId: inv._id, studentId: inv.studentId, period, kind: 'billing_issue' }
            });
        }
    }

    let created = 0;
    if (notificationDocs.length) {
        const bulkRes = await Notification.bulkWrite(
            notificationDocs.map((doc) => ({
                updateOne: {
                    filter: { ...tenantFilter, deduplicationKey: doc.deduplicationKey },
                    update: { $setOnInsert: doc },
                    upsert: true
                }
            })),
            { ordered: false }
        );
        created = bulkRes?.upsertedCount || 0;
    }

    if (notifyPrincipal && principalUsers.length) {
        const totalIssuedAmount = activeInvoices.reduce(
            (sum, inv) => sum + Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.paidAmount) || 0)),
            0
        );
        const actorLabel = actorUser?.profile?.fullName || actorUser?.username || 'Bộ phận Kế toán';
        const principalDocs = principalUsers.map((p) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: p._id,
            title: `Phát hành kỳ thu học phí ${period}`,
            message: `${actorLabel} vừa phát hành ${activeInvoices.length} phiếu thu học phí kỳ ${period} (Tổng phải thu: ${totalIssuedAmount.toLocaleString('vi-VN')}đ).`,
            type: 'finance',
            link: `/finance?period=${period}`,
            createdBy: actorUser?._id,
            metadata: { period, count: activeInvoices.length, totalIssuedAmount, kind: 'billing_issue_summary' }
        }));
        await Notification.insertMany(principalDocs).catch(() => {});
    }

    const skippedAlreadySent = Math.max(0, notificationDocs.length - created);
    const unlinkedInvoices = activeInvoices.filter((inv) => !parentsByStudent.has(String(inv.studentId))).length;

    return {
        invoices: activeInvoices.length,
        notifications: created,
        skippedAlreadySent,
        unlinkedInvoices
    };
};

const sortPeriodsChronologicallyDesc = (a, b) => {
    const [mA, yA] = String(a?.period || '').split('-').map(Number);
    const [mB, yB] = String(b?.period || '').split('-').map(Number);
    const scoreA = (yA || 0) * 100 + (mA || 0);
    const scoreB = (yB || 0) * 100 + (mB || 0);
    return scoreB - scoreA;
};

const getFeeSchedules = async (req, res) => {
    if (typeof req.query?.period !== 'string' || !PERIOD_PATTERN.test(req.query.period.trim())) {
        return res.status(400).json({ message: 'Kỳ thu phải có dạng MM-YYYY' });
    }
    const period = req.query.period.trim();
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const campusCtx = getReqCampusContext(req);
        const targetCampus = resolveEffectiveReadCampus(req);
        const scopedClassIds = targetCampus ? await getScopedClassroomIds(req, tenantFilter) : null;
        const scopedClassSet = scopedClassIds !== null ? new Set(scopedClassIds.map(String)) : null;
        const includeInactive = req.query?.includeInactive === 'true';
        const rawAll = await FeeSchedule.find({
            period,
            ...(includeInactive ? {} : { isActive: { $ne: false } }),
            ...tenantFilter
        }).sort({ classroomName: 1 }).lean();
        const raw = targetCampus
            ? rawAll.filter((item) => {
                if (item.classroomId) {
                    return scopedClassSet ? scopedClassSet.has(String(item.classroomId)) : true;
                }
                // Biểu phí mặc định toàn trường (`campusCode: ''` & `campus: ''`) luôn trả kèm để phân hiệu tham khảo
                if (!item.campusCode && !item.campus) return true;
                return recordMatchesCampus(targetCampus, item.campus, item.campusCode);
            })
            : rawAll;
        const data = raw.map((item) => ({
            ...item,
            isGlobalReferenceOnly: Boolean(campusCtx.isBranchLocked && !item.classroomId && !item.campusCode && !item.campus),
            totalAmount:
                typeof item.totalAmount === 'number' && item.totalAmount > 0
                    ? item.totalAmount
                    : Math.max(
                          0,
                          (Number(item.tuitionBase) || 0) +
                              (Number(item.mealFee) || 0) +
                              (Number(item.busFee) || 0) +
                              (Number(item.extraFee) || 0) +
                              (item.additionalItems || []).reduce((s, ad) => s + (Number(ad.amount) || 0), 0) -
                              (Number(item.discount) || 0)
                      )
        }));
        return res.json({ success: true, data });
    } catch (error) { return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tải mức thu đã lưu' }); }
};

const saveFeeSchedule = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;
        const campusCtx = getReqCampusContext(req);

        const body = req.body || {};
        const { classroomId, period, note } = body;
        const input = validateInvoiceInput(body);
        if (classroomId && !isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        const classroom = classroomId
            ? await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter }).select('name campus campusCode')
            : null;
        if (classroomId && !classroom) return res.status(404).json({ message: 'Không tìm thấy lớp đang hoạt động' });

        let resolvedCampusCode = '';
        let resolvedCampusName = '';
        if (classroom) {
            const clsCampus = assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
            resolvedCampusCode = clsCampus.code;
            resolvedCampusName = clsCampus.name;
        } else {
            const rawReqCampus = String(body.campusCode || body.campus || req.query?.campusCode || req.query?.campus || '').trim();
            if (campusCtx.isBranchLocked) {
                if (rawReqCampus && rawReqCampus.toLowerCase() !== 'all') {
                    assertCampusWriteAccess(req, rawReqCampus);
                } else if (body.isSchoolWideDefault === true || rawReqCampus.toLowerCase() === 'all') {
                    return res.status(403).json({
                        code: 'CAMPUS_ACCESS_FORBIDDEN',
                        message: 'Tài khoản phân hiệu không có quyền sửa biểu phí mặc định toàn trường'
                    });
                }
                resolvedCampusCode = campusCtx.campusCode;
                resolvedCampusName = campusCtx.campusName;
            } else if (rawReqCampus && rawReqCampus.toLowerCase() !== 'all') {
                const verified = assertCampusWriteAccess(req, rawReqCampus);
                resolvedCampusCode = verified.code;
                resolvedCampusName = verified.name;
            }
        }

        if (note !== undefined && note !== null && typeof note !== 'string') {
            return res.status(422).json({ message: 'Ghi chú mức thu phải là chuỗi ký tự' });
        }
        const normalizedNote = typeof note === 'string' ? note.trim() : '';
        if (normalizedNote.length > 1000) return res.status(422).json({ message: 'Ghi chú tối đa 1000 ký tự' });
        const scope = { period, campusCode: resolvedCampusCode, classroomId: classroom?._id || null, ...tenantFilter };
        const data = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền lưu mức thu hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            await lockOpenPeriod(fromPeriod(period), session, req);
            if (classroom && resolvedCampusCode) {
                const legacyDoc = await FeeSchedule.findOne({
                    period,
                    classroomId: classroom._id,
                    campusCode: { $in: ['', null] },
                    ...tenantFilter
                }).session(session);
                const exactDoc = await FeeSchedule.exists(scope).session(session);
                if (legacyDoc && !exactDoc) {
                    return FeeSchedule.findOneAndUpdate(
                        { _id: legacyDoc._id, ...tenantFilter },
                        {
                            $set: {
                                ...input,
                                period,
                                campusCode: resolvedCampusCode,
                                campus: resolvedCampusName,
                                classroomId: classroom._id,
                                classroomName: classroom.name || '',
                                note: normalizedNote,
                                isActive: true,
                                updatedBy: actor._id
                            }
                        },
                        { returnDocument: 'after', runValidators: true, strict: false, session }
                    );
                }
            }
            return FeeSchedule.findOneAndUpdate(scope, { $set: {
                ...input,
                period,
                campusCode: resolvedCampusCode,
                campus: resolvedCampusName,
                classroomId: scope.classroomId,
                classroomName: classroom?.name || '',
                note: normalizedNote,
                isActive: true,
                updatedBy: actor._id
            }, $setOnInsert: {
                ...(tenantId ? { tenantId } : { tenantId: null })
            } }, { upsert: true, returnDocument: 'after', runValidators: true, strict: false, session });
        });
        return res.json({ success: true, data, message: 'Đã lưu mức thu. Hóa đơn đã lập không thay đổi.' });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Mức thu kỳ/lớp này đã được lưu, vui lòng tải lại.' });
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể lưu mức thu' });
    }
};

const deleteFeeSchedule = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const campusCtx = getReqCampusContext(req);
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID mức thu không hợp lệ' });
        const outcome = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền xóa mức thu hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            const schedule = await FeeSchedule.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
            if (!schedule) return null;

            if (campusCtx.isBranchLocked) {
                if (!schedule.classroomId && !schedule.campusCode && !schedule.campus) {
                    const err = new Error('Tài khoản phân hiệu không có quyền sửa hoặc xóa biểu phí mặc định dùng chung toàn trường');
                    err.statusCode = 403;
                    err.code = 'CAMPUS_ACCESS_FORBIDDEN';
                    throw err;
                }
                if (schedule.classroomId) {
                    const cls = await Classroom.findOne({ _id: schedule.classroomId, ...tenantFilter })
                        .select('campus campusCode')
                        .session(session)
                        .lean();
                    assertCampusWriteAccess(req, schedule.campusCode || schedule.campus || cls?.campusCode || cls?.campus);
                } else {
                    assertCampusWriteAccess(req, schedule.campusCode || schedule.campus);
                }
            }

            await lockOpenPeriod(fromPeriod(schedule.period), session, req);

            const invoiceCheckFilter = {
                ...tenantFilter,
                period: schedule.period
            };
            if (schedule.classroomId) {
                invoiceCheckFilter.classroomId = schedule.classroomId;
            } else if (schedule.campusCode || schedule.campus) {
                const targetCamp = findCampusInTenant(req.tenant, schedule.campusCode || schedule.campus);
                if (targetCamp) {
                    const campClasses = await Classroom.find(
                        mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(targetCamp))
                    ).select('_id').session(session).lean();
                    invoiceCheckFilter.classroomId = { $in: campClasses.map((c) => c._id) };
                }
            }

            const hasIssuedInvoices = await TuitionFee.exists(invoiceCheckFilter).session(session);

            if (hasIssuedInvoices) {
                const deactivated = await FeeSchedule.findOneAndUpdate(
                    { _id: schedule._id, ...tenantFilter },
                    { $set: { isActive: false, updatedBy: actor._id } },
                    { returnDocument: 'after', strict: false, session }
                );
                return { action: 'deactivated', doc: deactivated };
            }

            const removed = await FeeSchedule.findOneAndDelete({ _id: schedule._id, ...tenantFilter }, { session });
            return { action: 'deleted', doc: removed };
        });
        if (!outcome || !outcome.doc) return res.status(404).json({ message: 'Không tìm thấy mức thu' });
        if (outcome.action === 'deactivated') {
            return res.json({
                success: true,
                action: 'deactivated',
                data: outcome.doc,
                message: 'Kỳ thu này đã phát sinh hóa đơn nên mức thu mẫu được chuyển sang ngừng áp dụng (isActive: false) để bảo toàn lịch sử đối chiếu.'
            });
        }
        return res.json({ success: true, action: 'deleted', message: 'Đã xóa mức thu mẫu. Hóa đơn đã lập không thay đổi.' });
    } catch (error) { return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể xóa mức thu' }); }
};

const getAccountingProcurementOverview = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const period = String(req.query.period || '');
        if (!PERIOD_PATTERN.test(period)) return res.status(400).json({ message: 'Kỳ tra cứu phải có dạng MM-YYYY' });
        const [month, year] = period.split('-').map(Number);
        const start = startOfWorkDate(`${year}-${String(month).padStart(2, '0')}-01`);
        const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
        const end = startOfWorkDate(nextMonth);
        const targetCampus = resolveEffectiveReadCampus(req);
        const campusCond = buildCampusMongoCondition(targetCampus);
        const reqFilter = mergeFilterWithCampus(
            {
                createdAt: { $gte: start, $lt: end },
                status: { $in: ['pending', 'approved_l1', 'approved', 'approved_l2'] },
                ...tenantFilter
            },
            campusCond
        );
        let scopedReqIdsForOrders = null;
        if (targetCampus) {
            scopedReqIdsForOrders = await ProcurementRequest.distinct(
                '_id',
                mergeFilterWithCampus({ ...tenantFilter }, campusCond)
            );
        }
        const poFilter = {
            orderDate: { $gte: start, $lt: end },
            status: 'ordered',
            ...tenantFilter,
            ...(scopedReqIdsForOrders !== null ? { requestId: { $in: scopedReqIdsForOrders } } : {})
        };
        const [rawRequests, orders] = await Promise.all([
            ProcurementRequest.find(reqFilter)
                .select('requesterName category totalEstimatedCost items status createdAt campus campusCode').sort({ createdAt: -1 }).lean(),
            PurchaseOrder.find(poFilter)
                .select('orderCode supplierName totalAmount status orderDate').sort({ orderDate: -1 }).lean()
        ]);
        const requests = rawRequests.map(({ items, ...rest }) => {
            const computedCost =
                Number(rest.totalEstimatedCost) > 0
                    ? Number(rest.totalEstimatedCost)
                    : (Array.isArray(items) ? items : []).reduce(
                          (s, it) => s + (Number(it?.totalEstimated) || Number(it?.quantity || 0) * Number(it?.estimatedPrice || 0)),
                          0
                      );
            return { ...rest, totalEstimatedCost: computedCost };
        });
        return res.json({ success: true, data: {
            period, requests, orders,
            pendingEstimate: requests.reduce((sum, item) => sum + (Number(item.totalEstimatedCost) || 0), 0),
            orderedCommitment: orders.reduce((sum, item) => sum + (Number(item.totalAmount) || 0), 0)
        } });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tải đề xuất và đơn mua của kỳ này' });
    }
};

// ==============================
// 1. Tạo hóa đơn học phí
// ==============================
const createTuitionFee = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const body = req.body || {};
        const {
            studentId,
            period,
            tuitionBase,
            mealFee,
            busFee,
            extraFee,
            discount,
            dueDate,
            note,
            additionalItems,
            deductPriorMeal = true,
            creditPeriod = '',
            dailyMealCreditRate,
            notifyParents = false
        } = body;
        const input = validateInvoiceInput({ period, tuitionBase, mealFee, busFee, extraFee, discount, dueDate, additionalItems });

        if (!isValidStudentId(studentId)) {
            return res.status(400).json({ message: 'ID học sinh không hợp lệ' });
        }

        // Kiểm tra học sinh trong cùng tenant
        const student = await Student.findOne({ _id: studentId, status: 'enrolled', ...tenantFilter });
        if (!student) {
            return res.status(404).json({ message: 'Không tìm thấy học sinh đang theo học' });
        }

        if (!student.classroomId) {
            return res.status(400).json({ message: 'Học sinh chưa được xếp lớp' });
        }

        const classroom = await Classroom.findOne({ _id: student.classroomId, status: 'active', ...tenantFilter });
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học của học sinh' });
        }
        assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);

        // Kiểm tra đã có hóa đơn cho kỳ này chưa trong tenant
        const existing = await TuitionFee.findOne({ studentId, period, status: { $ne: 'cancelled' }, ...tenantFilter });
        if (existing) {
            return res.status(409).json({ message: 'Học sinh đã có hóa đơn cho kỳ này' });
        }

        // Tự động khấu trừ tiền ăn từ số ngày nghỉ có phép của tháng trước (nếu có)
        const { prevPeriodLabel, byStudentId: creditByStudent } = await computePriorMonthMealCredits(
            [student._id],
            period,
            input.mealFee,
            tenantFilter,
            { deductPriorMeal, creditPeriod, dailyMealCreditRate }
        );
        const resolvedInvoiceInput = applyStudentMealCreditToInput(input, note, creditByStudent.get(String(student._id)), prevPeriodLabel || creditPeriod || period);

        // Tính tổng
        const fee = new TuitionFee({
            ...(tenantId ? { tenantId } : { tenantId: null }),
            studentId,
            studentName: student.fullName,
            classroomId: classroom._id,
            className: classroom.name,
            period,
            status: resolvedInvoiceInput.totalAmount === 0 ? 'paid' : 'unpaid',
            ...resolvedInvoiceInput
        });

        await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền tạo hóa đơn học phí hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            await lockOpenPeriod(fromPeriod(period), session, req);

            const existingInTx = await TuitionFee.findOne({ studentId, period, status: { $ne: 'cancelled' }, ...tenantFilter }).session(session);
            if (existingInTx) {
                const err = new Error('Học sinh đã có hóa đơn cho kỳ này');
                err.statusCode = 409;
                throw err;
            }

            await fee.save({ session });
        });

        let notificationSummary = null;
        if (notifyParents) {
            try {
                notificationSummary = await dispatchTuitionPeriodNotifications({
                    invoices: [fee],
                    period,
                    actorUser: req.user,
                    tenantId,
                    tenantFilter,
                    notifyPrincipal: req.user?.role === 'accountant'
                });
            } catch (notifErr) {
                logUnexpectedControllerError('Lỗi gửi thông báo học phí lẻ:', notifErr);
            }
        }

        res.status(201).json({
            message: 'Tạo hóa đơn học phí thành công',
            data: fee,
            ...(notificationSummary ? { notificationSummary } : {})
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Học sinh đã có hóa đơn cho kỳ này' });
        logUnexpectedControllerError(err);
        res.status(err.statusCode || 500).json({ message: err.message || 'Lỗi server' });
    }
};

// ==============================
// 2. Tạo nhiều hóa đơn cho cả lớp
// ==============================
const createBulkTuitionFees = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const body = req.body || {};
        const {
            classroomId,
            applyToAll = false,
            useSavedClassSchedules = false,
            skipExisting = false,
            notifyParents = false,
            period,
            tuitionBase,
            mealFee,
            busFee,
            extraFee,
            discount,
            dueDate,
            note,
            additionalItems,
            deductPriorMeal = true,
            creditPeriod = '',
            dailyMealCreditRate,
            studentCreditOverrides = null
        } = body;
        const input = validateInvoiceInput({ period, tuitionBase, mealFee, busFee, extraFee, discount, dueDate, additionalItems });

        if (!applyToAll && !isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }

        const campusCtx = getReqCampusContext(req);
        const rawBulkCampus = String(body.campusCode || body.campus || req.query?.campusCode || req.query?.campus || '').trim();
        const cleanBulkCampus = rawBulkCampus && rawBulkCampus.toLowerCase() !== 'all' ? rawBulkCampus : '';

        let classrooms;
        if (applyToAll) {
            let effectiveBulkCampus = null;
            if (campusCtx.isBranchLocked) {
                if (cleanBulkCampus) {
                    assertCampusWriteAccess(req, cleanBulkCampus);
                }
                effectiveBulkCampus = campusCtx.targetCampus;
            } else if (cleanBulkCampus) {
                effectiveBulkCampus = assertCampusWriteAccess(req, cleanBulkCampus).campus;
            }
            const bulkClsFilter = mergeFilterWithCampus(
                { status: 'active', ...tenantFilter },
                buildCampusMongoCondition(effectiveBulkCampus)
            );
            classrooms = await Classroom.find(bulkClsFilter).select('_id name campus campusCode');
        } else {
            const singleCls = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter })
                .select('_id name campus campusCode');
            if (singleCls) {
                assertCampusWriteAccess(req, singleCls.campusCode || singleCls.campus);
            }
            classrooms = [singleCls];
        }
        if (!classrooms.length || classrooms.some((classroom) => !classroom)) return res.status(404).json({ message: applyToAll ? 'Không có lớp đang hoạt động trong phạm vi phân hiệu' : 'Không tìm thấy lớp học' });
        const classroomIds = classrooms.map((classroom) => classroom._id);
        const classroomNames = new Map(classrooms.map((classroom) => [String(classroom._id), classroom.name]));
        const students = await Student.find({ classroomId: { $in: classroomIds }, status: 'enrolled', ...tenantFilter });
        if (students.length === 0) {
            return res.status(404).json({ message: applyToAll ? 'Không có học sinh đang theo học trong các lớp hoạt động' : 'Không có học sinh nào trong lớp' });
        }

        // Hỗ trợ tự động áp dụng biểu phí mẫu riêng của từng lớp (hoặc biểu phí mặc định phân hiệu) khi phát hành hàng loạt
        const classInputMap = new Map();
        if (applyToAll && useSavedClassSchedules) {
            const schedules = await FeeSchedule.find({ period, isActive: { $ne: false }, ...tenantFilter }).lean();
            const campusDefaultInputs = [];
            for (const sch of schedules) {
                try {
                    const parsedSch = validateInvoiceInput({
                        period,
                        tuitionBase: sch.tuitionBase,
                        mealFee: sch.mealFee,
                        busFee: sch.busFee,
                        extraFee: sch.extraFee,
                        discount: sch.discount,
                        dueDate: sch.dueDate ? new Date(sch.dueDate).toISOString().slice(0, 10) : dueDate,
                        additionalItems: sch.additionalItems || additionalItems
                    });
                    if (sch.classroomId) {
                        classInputMap.set(String(sch.classroomId), parsedSch);
                    } else if (sch.campusCode || sch.campus) {
                        campusDefaultInputs.push({ sch, parsedSch });
                    }
                } catch {
                    // Bỏ qua nếu biểu phí mẫu cũ không hợp lệ, dùng mức thu mặc định từ form
                }
            }
            if (campusDefaultInputs.length > 0) {
                for (const cls of classrooms) {
                    const cid = String(cls._id);
                    if (classInputMap.has(cid)) continue;
                    const clsCamp = findCampusInTenant(req.tenant, cls.campusCode || cls.campus);
                    const matchedDefault = clsCamp
                        ? campusDefaultInputs.find((d) => recordMatchesCampus(clsCamp, d.sch.campus, d.sch.campusCode))
                        : null;
                    if (matchedDefault) {
                        classInputMap.set(cid, matchedDefault.parsedSch);
                    }
                }
            }
        }

        const existed = await TuitionFee.find({
            studentId: { $in: students.map((student) => student._id) },
            period,
            status: { $ne: 'cancelled' },
            ...tenantFilter
        }).select('studentId studentName className');

        if (existed.length && !skipExisting) {
            return res.status(409).json({
                message: `${applyToAll ? 'Các lớp đã chọn' : 'Lớp'} đã có ${existed.length} hóa đơn kỳ ${period}. Không lập chồng hóa đơn.`,
                data: existed
            });
        }

        const existingIdSet = new Set(existed.map((e) => String(e.studentId)));
        const targetStudents = skipExisting
            ? students.filter((s) => !existingIdSet.has(String(s._id)))
            : students;

        if (targetStudents.length === 0) {
            return res.status(409).json({
                message: `Tất cả ${students.length} học sinh trong phạm vi chọn đã được lập phiếu thu kỳ ${period}.`,
                data: existed
            });
        }

        // Tự động khấu trừ tiền ăn những ngày nghỉ có phép của kỳ đối chiếu cho toàn bộ danh sách học sinh (1 câu aggregate duy nhất)
        const { prevPeriodLabel, byStudentId: creditByStudent } = await computePriorMonthMealCredits(
            targetStudents.map((student) => student._id),
            period,
            input.mealFee,
            tenantFilter,
            { deductPriorMeal, creditPeriod, dailyMealCreditRate }
        );

        const result = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền tạo hóa đơn hàng loạt hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            await lockOpenPeriod(fromPeriod(period), session, req);
            const existedInTx = await TuitionFee.find({
                studentId: { $in: targetStudents.map((student) => student._id) },
                period,
                status: { $ne: 'cancelled' },
                ...tenantFilter
            }).select('studentId studentName className').session(session);

            const existedInTxSet = new Set(existedInTx.map((e) => String(e.studentId)));
            if (existedInTx.length && !skipExisting) {
                const dupErr = new Error(`${applyToAll ? 'Các lớp đã chọn' : 'Lớp'} đã có ${existedInTx.length} hóa đơn kỳ ${period}. Không lập chồng hóa đơn.`);
                dupErr.statusCode = 409;
                throw dupErr;
            }

            const finalStudents = skipExisting
                ? targetStudents.filter((s) => !existedInTxSet.has(String(s._id)))
                : targetStudents;
            if (!finalStudents.length) {
                const dupErr = new Error(`Tất cả học sinh trong phạm vi chọn đã có phiếu thu kỳ ${period}.`);
                dupErr.statusCode = 409;
                throw dupErr;
            }

            const fees = finalStudents.map((student) => {
                const studentBaseInput = classInputMap.get(String(student.classroomId)) || input;
                const rawCredit = creditByStudent.get(String(student._id));
                const adjustedCreditMap = new Map();
                if (rawCredit && studentBaseInput.mealFee !== input.mealFee) {
                    const classRate = Number(dailyMealCreditRate) > 0
                        ? Math.round(Number(dailyMealCreditRate))
                        : Math.round(studentBaseInput.mealFee / 22);
                    adjustedCreditMap.set(String(student._id), {
                        ...rawCredit,
                        absentDays: rawCredit.absentDays,
                        deduction: Math.min(studentBaseInput.mealFee, Math.round(rawCredit.absentDays * classRate))
                    });
                } else if (rawCredit) {
                    adjustedCreditMap.set(String(student._id), rawCredit);
                }

                const effectiveCredit = resolveStudentCreditWithOverride(
                    student._id,
                    adjustedCreditMap,
                    studentCreditOverrides,
                    studentBaseInput.totalAmount
                );
                const resolvedStudentInput = applyStudentMealCreditToInput(
                    studentBaseInput,
                    note,
                    effectiveCredit,
                    prevPeriodLabel || creditPeriod || period
                );
                return {
                    ...(tenantId ? { tenantId } : { tenantId: null }),
                    studentId: student._id,
                    studentName: student.fullName,
                    classroomId: student.classroomId,
                    className: classroomNames.get(String(student.classroomId)) || student.className || '',
                    period,
                    status: resolvedStudentInput.totalAmount === 0 ? 'paid' : 'unpaid',
                    ...resolvedStudentInput
                };
            });
            return TuitionFee.insertMany(fees, session ? { session } : undefined);
        });

        let notificationSummary = null;
        if (notifyParents && result.length > 0) {
            try {
                notificationSummary = await dispatchTuitionPeriodNotifications({
                    invoices: result,
                    period,
                    actorUser: req.user,
                    tenantId,
                    tenantFilter,
                    notifyPrincipal: req.user?.role === 'accountant'
                });
            } catch (notifErr) {
                logUnexpectedControllerError('Lỗi gửi thông báo kỳ thu hàng loạt:', notifErr);
            }
        }

        const skippedCount = students.length - result.length;
        const invoicedClassCount = new Set(result.map((r) => String(r.classroomId))).size || classrooms.length;
        const notifNote = notificationSummary
            ? ` · Đã gửi ${notificationSummary.notifications} thông báo tới Phụ huynh.`
            : '';

        res.status(201).json({
            message: `Tạo hóa đơn thành công cho ${result.length} học sinh${applyToAll ? ` thuộc ${invoicedClassCount} lớp` : ''}${skippedCount > 0 ? ` (bỏ qua ${skippedCount} bé đã có phiếu thu)` : ''}${notifNote}`,
            data: result,
            skippedExistingCount: skippedCount,
            ...(notificationSummary ? { notificationSummary } : {})
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Một hoặc nhiều học sinh đã có hóa đơn cho kỳ này' });
        logUnexpectedControllerError(err);
        res.status(err.statusCode || 500).json({ message: err.message || 'Lỗi server' });
    }
};

const previewBulkTuitionFees = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

        const body = req.body || {};
        const {
            classroomId,
            applyToAll = false,
            useSavedClassSchedules = false,
            period,
            deductPriorMeal = true,
            creditPeriod = '',
            dailyMealCreditRate,
            studentCreditOverrides = null
        } = body;
        const input = validateInvoiceInput(body);
        if (!applyToAll && !isValidObjectId(classroomId)) return res.status(400).json({ message: 'Vui lòng chọn lớp hợp lệ' });
        const rawPreviewCampus = String(body.campusCode || body.campus || req.query?.campusCode || req.query?.campus || '').trim();
        const targetPreviewCampus = resolveEffectiveReadCampus(req, rawPreviewCampus);
        let classrooms;
        if (applyToAll) {
            classrooms = await Classroom.find(
                mergeFilterWithCampus({ status: 'active', ...tenantFilter }, buildCampusMongoCondition(targetPreviewCampus))
            ).select('_id name campus campusCode').lean();
        } else {
            const singleCls = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter })
                .select('_id name campus campusCode')
                .lean();
            if (singleCls && targetPreviewCampus && !recordMatchesCampus(targetPreviewCampus, singleCls.campus, singleCls.campusCode)) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
            classrooms = [singleCls];
        }
        if (!classrooms.length || classrooms.some((item) => !item)) return res.status(404).json({ message: 'Không tìm thấy lớp đang hoạt động' });
        const classIds = classrooms.map((item) => item._id);
        const classNameMap = new Map(classrooms.map((c) => [String(c._id), c.name]));

        const classInputMap = new Map();
        if (applyToAll && useSavedClassSchedules) {
            const schedules = await FeeSchedule.find({ period, isActive: { $ne: false }, ...tenantFilter }).lean();
            const campusDefaultInputs = [];
            for (const sch of schedules) {
                try {
                    const parsedSch = validateInvoiceInput({
                        period,
                        tuitionBase: sch.tuitionBase,
                        mealFee: sch.mealFee,
                        busFee: sch.busFee,
                        extraFee: sch.extraFee,
                        discount: sch.discount,
                        dueDate: sch.dueDate ? new Date(sch.dueDate).toISOString().slice(0, 10) : body.dueDate,
                        additionalItems: sch.additionalItems || body.additionalItems
                    });
                    if (sch.classroomId) {
                        classInputMap.set(String(sch.classroomId), parsedSch);
                    } else if (sch.campusCode || sch.campus) {
                        campusDefaultInputs.push({ sch, parsedSch });
                    }
                } catch {
                    // Dùng mức thu chung nếu bản mẫu lớp lỗi
                }
            }
            if (campusDefaultInputs.length > 0) {
                for (const cls of classrooms) {
                    const cid = String(cls._id);
                    if (classInputMap.has(cid)) continue;
                    const clsCamp = findCampusInTenant(req.tenant, cls.campusCode || cls.campus);
                    const matchedDefault = clsCamp
                        ? campusDefaultInputs.find((d) => recordMatchesCampus(clsCamp, d.sch.campus, d.sch.campusCode))
                        : null;
                    if (matchedDefault) {
                        classInputMap.set(cid, matchedDefault.parsedSch);
                    }
                }
            }
        }

        const students = await Student.find({ classroomId: { $in: classIds }, status: 'enrolled', ...tenantFilter })
            .select('_id studentCode fullName className classroomId')
            .sort({ className: 1, fullName: 1 })
            .lean();
        const existing = await TuitionFee.find({
            studentId: { $in: students.map((item) => item._id) },
            period,
            status: { $ne: 'cancelled' },
            ...tenantFilter
        }).select('studentId').lean();
        const existingIds = new Set(existing.map((item) => String(item.studentId)));
        const { prevPeriodLabel, dailyMealRate, byStudentId: creditByStudent } = await computePriorMonthMealCredits(
            students.map((item) => item._id),
            period,
            input.mealFee,
            tenantFilter,
            { deductPriorMeal, creditPeriod, dailyMealCreditRate }
        );
        let netTotalAmount = 0;
        let newNetTotalAmount = 0;
        let totalMealCreditDeduction = 0;
        let mealCreditStudents = 0;
        const studentCredits = [];

        for (const student of students) {
            const alreadyIssued = existingIds.has(String(student._id));
            const studentBaseInput = classInputMap.get(String(student.classroomId)) || input;
            const autoCredit = creditByStudent.get(String(student._id));
            const adjustedCreditMap = new Map();
            if (autoCredit && studentBaseInput.mealFee !== input.mealFee) {
                const classRate = Number(dailyMealCreditRate) > 0
                    ? Math.round(Number(dailyMealCreditRate))
                    : Math.round(studentBaseInput.mealFee / 22);
                adjustedCreditMap.set(String(student._id), {
                    ...autoCredit,
                    absentDays: autoCredit.absentDays,
                    deduction: Math.min(studentBaseInput.mealFee, Math.round(autoCredit.absentDays * classRate))
                });
            } else if (autoCredit) {
                adjustedCreditMap.set(String(student._id), autoCredit);
            }

            const effectiveCredit = resolveStudentCreditWithOverride(
                student._id,
                adjustedCreditMap,
                studentCreditOverrides,
                studentBaseInput.totalAmount
            );
            const appliedDeduction = effectiveCredit?.deduction || 0;
            const studentTotal = Math.max(0, studentBaseInput.totalAmount - appliedDeduction);
            netTotalAmount += studentTotal;
            if (!alreadyIssued) {
                newNetTotalAmount += studentTotal;
            }
            if (appliedDeduction > 0 && !alreadyIssued) {
                totalMealCreditDeduction += appliedDeduction;
                mealCreditStudents += 1;
            }
            studentCredits.push({
                studentId: student._id,
                studentCode: student.studentCode || '',
                fullName: student.fullName,
                className: classNameMap.get(String(student.classroomId)) || student.className || '',
                alreadyIssued,
                baseTotal: studentBaseInput.totalAmount,
                absentDays: autoCredit?.absentDays || 0,
                suggestedDeduction: adjustedCreditMap.get(String(student._id))?.deduction || 0,
                appliedDeduction,
                finalTotal: studentTotal
            });
        }
        const byClass = classrooms.map((item) => {
            const classStudents = students.filter((student) => String(student.classroomId) === String(item._id));
            return {
                classroomId: item._id,
                name: item.name,
                hasCustomSchedule: classInputMap.has(String(item._id)),
                studentCount: classStudents.length,
                existingCount: classStudents.filter((student) => existingIds.has(String(student._id))).length
            };
        });
        const newStudentsCount = Math.max(0, students.length - existingIds.size);
        return res.json({
            success: true,
            data: {
                period,
                dueDate: input.dueDate,
                perStudent: input.totalAmount,
                studentCount: students.length,
                existingCount: existingIds.size,
                newStudentsCount,
                totalAmount: newStudentsCount > 0 && existingIds.size > 0 ? newNetTotalAmount : netTotalAmount,
                allStudentsTotalAmount: netTotalAmount,
                mealCreditPeriod: prevPeriodLabel,
                dailyMealCreditRate: dailyMealRate,
                mealCreditStudents,
                totalMealCreditDeduction,
                studentCredits,
                byClass,
                canCreate: students.length > 0 && existingIds.size === 0,
                canCreateSupplement: newStudentsCount > 0
            }
        });
    } catch (error) { return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể xem trước hóa đơn' }); }
};

// ==============================
// 3. Thanh toán học phí (transaction + idempotency)
// ==============================
const makePayment = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const body = req.body || {};
        if (isValidObjectId(body.invoiceId)) {
            const preCheckInvoice = await TuitionFee.findOne({ _id: body.invoiceId, ...tenantFilter })
                .select('classroomId')
                .lean();
            if (preCheckInvoice) {
                await assertInvoiceClassroomWriteScope(req, preCheckInvoice, tenantFilter);
            }
        }
        const idempotencyKey = req.get('Idempotency-Key') || body.idempotencyKey || body.txnRef;
        const { payment, invoice, replayed } = await recordPayment(body, req.user, idempotencyKey, req);
        if (!replayed) {
            // Thanh toán đã commit trong transaction riêng. Thông báo là tác vụ
            // phụ; không được để lỗi thông báo biến một khoản thu thành lỗi giả.
            try {
                const [parents, principals] = await Promise.all([
                    User.find({ role: 'parent', 'parentInfo.studentIds': invoice.studentId, status: 'active', ...tenantFilter }).select('_id'),
                    User.find({ role: 'principal', status: 'active', ...tenantFilter }).select('_id')
                ]);
                const collectedBy = req.user.profile?.fullName || req.user.username;
                const amountText = `${Number(payment.amount).toLocaleString('vi-VN')}đ`;
                const payNotifTenantId = req.tenantId || req.user?.tenantId || invoice.tenantId || null;
                const notifications = [
                    ...parents.map((parent) => ({
                        ...(payNotifTenantId ? { tenantId: payNotifTenantId } : {}),
                        recipientId: parent._id, title: 'Đã ghi nhận thanh toán học phí',
                        message: `Nhà trường đã ghi nhận ${amountText} cho học phí của ${invoice.studentName}.`,
                        type: 'finance', link: '/parent-portal?tab=finance', createdBy: req.user._id,
                        metadata: { invoiceId: invoice._id, paymentId: payment._id }
                    })),
                    ...principals.map((principal) => ({
                        ...(payNotifTenantId ? { tenantId: payNotifTenantId } : {}),
                        recipientId: principal._id, title: 'Kế toán đã ghi nhận khoản thu',
                        message: `${collectedBy} đã ghi nhận ${amountText} của ${invoice.studentName} (${invoice.className}, kỳ ${invoice.period}).`,
                        type: 'finance', link: `/finance?period=${invoice.period}`, createdBy: req.user._id,
                        metadata: { invoiceId: invoice._id, paymentId: payment._id, collectorId: req.user._id }
                    }))
                ];
                if (notifications.length) await Notification.insertMany(notifications);
            } catch (notificationError) {
                logUnexpectedControllerError('Đã thu tiền nhưng không thể gửi thông báo:', notificationError);
            }
        }

        res.status(replayed ? 200 : 201).json({
            message: replayed ? 'Yêu cầu thanh toán đã được ghi nhận trước đó' : 'Thanh toán thành công',
            data: {
                payment,
                invoice: {
                    _id: invoice._id,
                    status: invoice.status,
                    paidAmount: invoice.paidAmount,
                    totalAmount: invoice.totalAmount
                }
            },
            replayed
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(err.statusCode || 500).json({ message: err.message || 'Lỗi server' });
    }
};

// ==============================
// 4. Lấy danh sách hóa đơn theo học sinh
// ==============================
const getTuitionByStudent = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { studentId } = req.params;
        if (!isValidStudentId(studentId)) {
            return res.status(400).json({ message: 'ID học sinh không hợp lệ' });
        }

        const student = await Student.findOne({ _id: studentId, ...tenantFilter }).select('_id tenantId classroomId');
        if (!student) {
            return res.status(404).json({ message: 'Không tìm thấy học sinh' });
        }

        if (isParent(req.user)) {
            if (!canAccessStudent(req.user, student, req)) {
                return res.status(403).json({ message: 'Bạn không có quyền xem học phí của học sinh này' });
            }
        } else {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
            if (
                scopedClassIds !== null &&
                (!student.classroomId || !scopedClassIds.some((id) => String(id) === String(student.classroomId)))
            ) {
                return res.status(403).json({ message: 'Học sinh không thuộc phạm vi phân hiệu của bạn' });
            }
        }

        const rawFees = await TuitionFee.find({ studentId, ...tenantFilter }).limit(120).lean();
        const fees = rawFees.sort(sortPeriodsChronologicallyDesc);
        return res.json({
            message: 'Lấy danh sách hóa đơn thành công',
            data: fees
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi server' });
    }
};

// ==============================
// 5. Lấy danh sách hóa đơn theo lớp
// ==============================
const getTuitionByClass = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { classroomId } = req.params;
        const { period } = req.query;
        if (!isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }
        const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id campus campusCode').lean();
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        }
        if (!isParent(req.user)) {
            const targetCampus = resolveEffectiveReadCampus(req);
            if (targetCampus && !recordMatchesCampus(targetCampus, classroom.campus, classroom.campusCode)) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
        }
        const filter = { classroomId, ...tenantFilter };
        if (period !== undefined && period !== '') {
            if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) {
                return res.status(400).json({ message: 'Kỳ thu phải có dạng MM-YYYY' });
            }
            filter.period = period.trim();
        }

        const fees = await TuitionFee.find(filter).sort({ studentName: 1 }).limit(300).lean();
        return res.json({
            message: 'Lấy danh sách hóa đơn theo lớp thành công',
            data: fees
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi server' });
    }
};

// Danh sách nghiệp vụ cho kế toán: lọc, tìm (không dấu + mã HS) và phân trang phía server.
const getInvoices = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { classroomId, campus, period, status, search = '', page = 1, limit = 20 } = req.query;
        const { safePage, safeLimit } = normalizeSafePagination(page, limit, 20);
        const filter = { ...tenantFilter };
        const scopedClassIds = !isParent(req.user)
            ? await getScopedClassroomIds(req, tenantFilter, { requestedCampus: campus })
            : null;
        if (classroomId) {
            if (!isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id').lean();
            if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
            if (scopedClassIds !== null && !scopedClassIds.some((id) => String(id) === String(classroomId))) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
            filter.classroomId = new mongoose.Types.ObjectId(classroomId);
        } else if (scopedClassIds !== null) {
            filter.classroomId = { $in: scopedClassIds };
        }
        if (period !== undefined && period !== '') {
            if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) {
                return res.status(400).json({ message: 'Kỳ thu phải có dạng MM-YYYY' });
            }
            filter.period = period.trim();
        }
        if (status !== undefined && status !== '') {
            if (typeof status !== 'string' || !['unpaid', 'partial', 'paid', 'cancelled'].includes(status.trim())) {
                return res.status(400).json({ message: 'Trạng thái hóa đơn không hợp lệ' });
            }
            filter.status = status.trim();
        }
        if (search !== undefined && typeof search !== 'string') return res.status(400).json({ message: 'Từ khóa tìm kiếm hóa đơn không hợp lệ' });
        if (typeof search === 'string' && search.trim()) {
            const trimmed = search.trim().slice(0, 120);
            const vnPattern = buildVietnameseSearchRegex(trimmed);
            const safeRegex = new RegExp(vnPattern || escapeRegex(trimmed), 'i');
            const codeRegex = new RegExp(escapeRegex(trimmed), 'i');
            const matchedStudents = await Student.find({
                ...tenantFilter,
                $or: [
                    { fullName: safeRegex },
                    { studentCode: codeRegex },
                    { nickname: safeRegex }
                ]
            }).select('_id').limit(300).lean();
            filter.$or = [
                { studentName: safeRegex },
                { studentCode: safeRegex },
                { className: safeRegex },
                ...(matchedStudents.length ? [{ studentId: { $in: matchedStudents.map((st) => st._id) } }] : [])
            ];
        }
        const [rawInvoices, total] = await Promise.all([
            TuitionFee.find(filter).sort({ dueDate: 1, studentName: 1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean(),
            TuitionFee.countDocuments(filter)
        ]);
        const studentIds = [...new Set(rawInvoices.map((inv) => inv.studentId).filter(Boolean))];
        const studentDocs = studentIds.length
            ? await Student.find({ _id: { $in: studentIds }, ...tenantFilter }).select('_id studentCode').lean()
            : [];
        const codeByStudentId = new Map(studentDocs.map((st) => [String(st._id), st.studentCode || '']));
        const data = rawInvoices.map((inv) => ({
            ...inv,
            studentCode: inv.studentCode || codeByStudentId.get(String(inv.studentId)) || ''
        }));
        return res.json({ success: true, data, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) } });
    } catch (err) { return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lấy danh sách hóa đơn' }); }
};

const getDebtReport = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { classroomId, campus, period, status } = req.query;
        if (status !== undefined && status !== '' && typeof status !== 'string') {
            return res.status(400).json({ message: 'Trạng thái công nợ không hợp lệ' });
        }
        const filter = { status: { $in: ['unpaid', 'partial'] }, ...tenantFilter };
        if (typeof status === 'string' && status.trim()) {
            if (!['unpaid', 'partial'].includes(status.trim())) {
                return res.status(400).json({ message: 'Trạng thái công nợ không hợp lệ' });
            }
            filter.status = status.trim();
        }
        const scopedDebtClassIds = !isParent(req.user)
            ? await getScopedClassroomIds(req, tenantFilter, { requestedCampus: campus })
            : null;
        if (classroomId) {
            if (!isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id').lean();
            if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
            if (scopedDebtClassIds !== null && !scopedDebtClassIds.some((id) => String(id) === String(classroomId))) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
            filter.classroomId = new mongoose.Types.ObjectId(classroomId);
        } else if (scopedDebtClassIds !== null) {
            filter.classroomId = { $in: scopedDebtClassIds };
        }
        if (period !== undefined && period !== '') {
            if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) {
                return res.status(400).json({ message: 'Kỳ thu phải có dạng MM-YYYY' });
            }
            filter.period = period.trim();
        }
        const { safePage: page, safeLimit: limit } = normalizeSafePagination(req.query.page, req.query.limit, 10);
        const overdueBefore = new Date(`${getWorkDate()}T00:00:00.000Z`);
        const [data, totals] = await Promise.all([
            TuitionFee.find(filter).sort({ dueDate: 1, studentName: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
            TuitionFee.aggregate([{ $match: filter }, { $project: {
                remaining: { $max: [0, { $subtract: ['$totalAmount', '$paidAmount'] }] },
                dueDate: 1,
                isPartial: { $cond: [{ $eq: ['$status', 'partial'] }, 1, 0] }
            } }, { $group: { _id: null, invoices: { $sum: 1 }, partialInvoices: { $sum: '$isPartial' }, totalDebt: { $sum: '$remaining' },
                overdueDebt: { $sum: { $cond: [{ $lt: ['$dueDate', overdueBefore] }, '$remaining', 0] } } } }])
        ]);
        const summary = totals[0] || { invoices: 0, partialInvoices: 0, totalDebt: 0, overdueDebt: 0 };
        const debts = data.map((invoice) => ({ ...invoice, remainingAmount: Math.max(0, invoice.totalAmount - invoice.paidAmount), overdue: invoice.dueDate < overdueBefore }));
        return res.json({ success: true, data: debts, summary: { invoices: summary.invoices, partialInvoices: summary.partialInvoices || 0, totalDebt: summary.totalDebt, overdueDebt: summary.overdueDebt },
            pagination: { page, limit, total: summary.invoices, totalPages: Math.max(1, Math.ceil(summary.invoices / limit)) } });
    } catch (err) { return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lập báo cáo công nợ' }); }
};

// ==============================
// 6. Lấy lịch sử thanh toán của hóa đơn
// ==============================
const getPaymentsByInvoice = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { invoiceId } = req.params;
        if (!isValidObjectId(invoiceId)) {
            return res.status(400).json({ message: 'ID hóa đơn không hợp lệ' });
        }
        const invoice = await TuitionFee.findOne({ _id: invoiceId, ...tenantFilter }).select('studentId classroomId tenantId');
        if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn' });
        if (!await invoiceScope(req, invoice)) return res.status(403).json({ message: 'Bạn không có quyền xem biên lai của học sinh này' });
        const payments = await Payment.find({ invoiceId, ...tenantFilter }).sort({ paidAt: -1 }).limit(100).lean();
        return res.json({
            message: 'Lấy lịch sử thanh toán thành công',
            data: payments
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi server' });
    }
};

const getReceipt = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { paymentId } = req.params;
        if (!isValidObjectId(paymentId)) return res.status(400).json({ message: 'ID biên lai không hợp lệ' });
        const payment = await Payment.findOne({ _id: paymentId, ...tenantFilter }).lean();
        if (!payment) return res.status(404).json({ message: 'Không tìm thấy biên lai' });
        const invoice = await TuitionFee.findOne({ _id: payment.invoiceId, ...tenantFilter }).lean();
        if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn tương ứng' });
        if (!await invoiceScope(req, invoice)) return res.status(403).json({ message: 'Bạn không có quyền xem biên lai này' });
        return res.json({ success: true, data: { receiptNumber: payment.receiptNumber || `PT-LEGACY-${payment._id.toString().slice(-6).toUpperCase()}`, paidAt: payment.paidAt, amount: payment.amount, method: payment.method, txnRef: payment.txnRef || '', note: payment.note || '', studentName: invoice.studentName, className: invoice.className, period: invoice.period, invoiceId: invoice._id, totalAmount: invoice.totalAmount, paidAmount: invoice.paidAmount, tuitionBase: invoice.tuitionBase, mealFee: invoice.mealFee, busFee: invoice.busFee, extraFee: invoice.extraFee, additionalItems: invoice.additionalItems || [], discount: invoice.discount } });
    } catch (err) { return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể lấy biên lai' }); }
};

// ==============================
// 7. Hủy hóa đơn chưa thu (admin, principal, accountant)
// ==============================
const cancelTuitionFee = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'ID hóa đơn không hợp lệ' });
        }
        const body = req.body || {};
        if (typeof body.reason !== 'string') {
            return res.status(422).json({ message: 'Lý do hủy hóa đơn phải là chuỗi ký tự hợp lệ' });
        }
        const reason = body.reason.trim();
        if (reason.length < 5 || reason.length > 1000) {
            return res.status(422).json({ message: 'Vui lòng nhập lý do hủy hóa đơn (từ 5 đến 1000 ký tự)' });
        }
        const current = await TuitionFee.findOne({ _id: id, ...tenantFilter });
        if (!current) return res.status(404).json({ message: 'Không tìm thấy hóa đơn' });
        await assertInvoiceClassroomWriteScope(req, current, tenantFilter);
        if (current.status === 'cancelled') return res.status(409).json({ message: 'Hóa đơn đã được hủy trước đó' });
        const [hasPayment, hasRefund, hasAdjustment] = await Promise.all([
            Payment.exists({ invoiceId: current._id, ...tenantFilter }),
            TuitionRefundRequest.exists({ invoiceId: current._id, status: { $in: ['pending', 'approved', 'paid'] }, ...tenantFilter }),
            InvoiceAdjustment.exists({ invoiceId: current._id, ...tenantFilter })
        ]);
        if (current.paidAmount > 0 || hasPayment) {
            return res.status(409).json({ message: 'Không thể hủy hóa đơn đã phát sinh giao dịch thu tiền. Vui lòng sử dụng chức năng Điều chỉnh / Hoàn phí.' });
        }
        if (hasRefund || hasAdjustment) {
            return res.status(409).json({ message: 'Hóa đơn đã phát sinh điều chỉnh hoặc yêu cầu hoàn phí trên sổ quỹ; hãy dùng nghiệp vụ hoàn tiền hoặc điều chỉnh thay vì hủy.' });
        }
        const fee = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'principal', 'accountant'].includes(actor.role)) {
                const err = new Error('Chỉ Quản trị trường, Ban Giám hiệu hoặc Kế toán mới có quyền hủy hóa đơn');
                err.statusCode = 403;
                throw err;
            }
            const txPayment = await Payment.exists({ invoiceId: current._id, ...tenantFilter }).session(session);
            const txRefund = await TuitionRefundRequest.exists({ invoiceId: current._id, status: { $in: ['pending', 'approved', 'paid'] }, ...tenantFilter }).session(session);
            const txAdjust = await InvoiceAdjustment.exists({ invoiceId: current._id, ...tenantFilter }).session(session);
            if (txPayment) {
                const err = new Error('Không thể hủy hóa đơn đã phát sinh giao dịch thu tiền. Vui lòng sử dụng chức năng Điều chỉnh / Hoàn phí.');
                err.statusCode = 409;
                throw err;
            }
            if (txRefund || txAdjust) {
                const err = new Error('Hóa đơn đã phát sinh chứng từ liên kết trên sổ quỹ nên không thể hủy');
                err.statusCode = 409;
                throw err;
            }
            await lockOpenPeriod(fromPeriod(current.period), session, req);
            return TuitionFee.findOneAndUpdate({ _id: id, paidAmount: 0, status: { $ne: 'cancelled' }, ...tenantFilter }, {
                status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor._id,
                cancelledByName: actor.profile?.fullName || actor.username, cancelReason: reason
            }, { returnDocument: 'after', session });
        });
        if (!fee) return res.status(409).json({ message: 'Hóa đơn vừa thay đổi trạng thái hoặc đã phát sinh thanh toán; vui lòng tải lại và kiểm tra lại' });
        return res.json({
            message: 'Hủy hóa đơn thành công',
            data: fee
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Lỗi server' });
    }
};

const sendDebtReminders = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const body = req.body || {};
        const { period, classroomId, overdueOnly = false } = body;
        if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) return res.status(400).json({ message: 'Chọn kỳ thu trước khi nhắc công nợ' });
        const filter = { status: { $in: ['unpaid', 'partial'] }, ...tenantFilter };
        filter.period = period;
        if (classroomId) {
            if (!isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id campus campusCode').lean();
            if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
            assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
            filter.classroomId = classroomId;
        } else {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter, {
                requestedCampus: body.campusCode || body.campus || ''
            });
            if (scopedClassIds !== null) {
                filter.classroomId = { $in: scopedClassIds };
            }
        }
        const today = getWorkDate();
        if (overdueOnly) filter.dueDate = { $lt: new Date(`${today}T00:00:00.000Z`) };
        const invoices = await TuitionFee.find(filter).select('studentId studentName period totalAmount paidAmount dueDate');
        const studentIds = invoices.map((invoice) => invoice.studentId);
        const parentUsers = studentIds.length
            ? await User.find({ role: 'parent', status: 'active', 'parentInfo.studentIds': { $in: studentIds }, ...tenantFilter }).select('_id parentInfo.studentIds')
            : [];
        const notificationDocs = [];
        const parentsByStudent = new Map();
        for (const parent of parentUsers) for (const studentId of parent.parentInfo?.studentIds || []) {
            const key = String(studentId);
            if (!parentsByStudent.has(key)) parentsByStudent.set(key, []);
            parentsByStudent.get(key).push(parent);
        }
        for (const invoice of invoices) {
            const parents = parentsByStudent.get(String(invoice.studentId)) || [];
            const remaining = invoice.totalAmount - invoice.paidAmount;
            parents.forEach((parent) => notificationDocs.push({
                ...(tenantId ? { tenantId } : {}),
                recipientId: parent._id, title: overdueOnly ? 'Nhắc học phí quá hạn' : 'Nhắc thanh toán học phí',
                message: `${invoice.studentName} còn ${remaining.toLocaleString('vi-VN')}đ học phí kỳ ${invoice.period}, hạn thanh toán ${invoice.dueDate.toLocaleDateString('vi-VN')}.`,
                type: 'finance', link: '/parent-portal?tab=finance', createdBy: req.user._id,
                deduplicationKey: `debt:${today}:${invoice._id}:${parent._id}`,
                metadata: { invoiceId: invoice._id, studentId: invoice.studentId }
            }));
        }
        const result = notificationDocs.length ? await Notification.bulkWrite(notificationDocs.map((document) => ({ updateOne: {
            filter: { ...tenantFilter, deduplicationKey: document.deduplicationKey }, update: { $setOnInsert: document }, upsert: true
        } })), { ordered: false }) : null;
        const created = result?.upsertedCount || 0;
        const skippedToday = notificationDocs.length - created;
        const unlinkedInvoices = invoices.filter((invoice) => !parentsByStudent.has(String(invoice.studentId))).length;
        const details = [];
        if (skippedToday > 0) details.push(`${skippedToday} thông báo đã gửi trong hôm nay nên không gửi lặp lại`);
        if (unlinkedInvoices > 0) details.push(`còn ${unlinkedInvoices}/${invoices.length} hóa đơn nợ chưa gửi được vì học sinh chưa liên kết tài khoản phụ huynh`);
        const message = invoices.length === 0
            ? 'Không có hóa đơn còn nợ nào trong kỳ đã chọn.'
            : `Đã tạo ${created} thông báo nhắc học phí mới${details.length ? ` (${details.join('; ')})` : ''}.`;
        return res.json({ success: true, message,
            data: { invoices: invoices.length, notifications: created, skippedToday, unlinkedInvoices } });
    } catch (err) { return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể gửi nhắc nợ' }); }
};

/**
 * Chủ động gửi "Thông báo kỳ thu học phí mới" (ngữ điệu lịch sự đầu tháng) tới Phụ huynh
 * cho toàn bộ hoặc 1 lớp trong kỳ, tránh trùng lặp cho các phụ huynh đã nhận thông báo.
 */
const notifyBillingPeriod = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const { period, classroomId, forceResend = false } = req.body || {};
        if (!PERIOD_PATTERN.test(String(period || ''))) {
            return res.status(400).json({ message: 'Vui lòng chọn kỳ thu hợp lệ (MM-YYYY)' });
        }
        const filter = { period, status: { $in: ['unpaid', 'partial'] }, ...tenantFilter };
        if (classroomId) {
            if (!isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id campus campusCode').lean();
            if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
            assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
            filter.classroomId = classroomId;
        } else {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter, {
                requestedCampus: req.body?.campusCode || req.body?.campus || ''
            });
            if (scopedClassIds !== null) {
                filter.classroomId = { $in: scopedClassIds };
            }
        }
        const invoices = await TuitionFee.find(filter)
            .select('_id studentId studentName period status totalAmount paidAmount dueDate note')
            .lean();

        if (!invoices.length) {
            return res.json({
                success: true,
                message: `Chưa có phiếu thu cần đóng nào trong kỳ ${period} để gửi thông báo.`,
                data: { invoices: 0, notifications: 0, skippedAlreadySent: 0, unlinkedInvoices: 0 }
            });
        }

        const summary = await dispatchTuitionPeriodNotifications({
            invoices,
            period,
            actorUser: req.user,
            tenantId,
            tenantFilter,
            notifyPrincipal: false,
            forceResend: Boolean(forceResend)
        });

        const details = [];
        if (summary.skippedAlreadySent > 0) {
            details.push(`${summary.skippedAlreadySent} phụ huynh đã nhận thông báo kỳ này trước đó`);
        }
        if (summary.unlinkedInvoices > 0) {
            details.push(`${summary.unlinkedInvoices} bé chưa liên kết tài khoản phụ huynh`);
        }

        return res.json({
            success: true,
            message: `Đã gửi ${summary.notifications} thông báo học phí kỳ ${period} tới Phụ huynh${details.length ? ` (${details.join('; ')})` : ''}.`,
            data: summary
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể gửi thông báo kỳ thu học phí'
        });
    }
};

const adjustTuitionFee = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const { id } = req.params;
        const body = req.body || {};
        const { type, amount, reason } = body;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID hóa đơn không hợp lệ' });
        if (type === 'refund') return res.status(409).json({ message: 'Hoàn tiền phải qua yêu cầu phê duyệt trước khi ghi chi' });
        if (!['discount', 'surcharge'].includes(type)) return res.status(400).json({ message: 'Loại điều chỉnh không hợp lệ' });
        if (typeof amount === 'boolean' || amount === '' || amount === null || amount === undefined || typeof amount === 'object') {
            return res.status(422).json({ message: 'Số tiền điều chỉnh phải là số nguyên VND lớn hơn 0' });
        }
        const value = Number(amount);
        if (!Number.isSafeInteger(value) || value <= 0) {
            return res.status(422).json({ message: 'Số tiền điều chỉnh phải là số nguyên VND lớn hơn 0' });
        }
        if (typeof reason !== 'string') {
            return res.status(422).json({ message: 'Lý do điều chỉnh phải là chuỗi ký tự hợp lệ' });
        }
        const normalizedReason = reason.trim();
        if (normalizedReason.length < 5) return res.status(422).json({ message: 'Vui lòng nhập lý do điều chỉnh (ít nhất 5 ký tự)' });
        if (normalizedReason.length > 1000) return res.status(422).json({ message: 'Lý do tối đa 1000 ký tự' });
        const result = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền điều chỉnh hóa đơn hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            const invoice = await TuitionFee.findOne({ _id: id, ...tenantFilter }).session(session);
            if (!invoice) throw Object.assign(new Error('Không tìm thấy hóa đơn'), { statusCode: 404 });
            await assertInvoiceClassroomWriteScope(req, invoice, tenantFilter, session);
            await lockOpenPeriod(fromPeriod(invoice.period), session, req);
            if (invoice.status === 'cancelled') throw Object.assign(new Error('Không thể điều chỉnh hóa đơn đã hủy'), { statusCode: 409 });
            const before = { totalAmount: invoice.totalAmount, paidAmount: invoice.paidAmount, status: invoice.status };
            if (type === 'discount') {
                if (value > invoice.totalAmount - invoice.paidAmount) throw Object.assign(new Error('Giảm trừ không được làm tổng hóa đơn thấp hơn số tiền đã thu'), { statusCode: 422 });
                invoice.discount += value;
                invoice.totalAmount -= value;
            }
            if (type === 'surcharge') {
                invoice.extraFee += value;
                invoice.totalAmount += value;
            }
            invoice.status = invoice.paidAmount >= invoice.totalAmount ? 'paid' : (invoice.paidAmount > 0 ? 'partial' : 'unpaid');
            await invoice.save({ session });
            const after = { totalAmount: invoice.totalAmount, paidAmount: invoice.paidAmount, status: invoice.status };
            const adjustment = (await InvoiceAdjustment.create([{
                ...(tenantId ? { tenantId } : { tenantId: null }),
                invoiceId: invoice._id, type, amount: value, reason: normalizedReason,
                recordedBy: actor._id, recordedByName: actor.profile?.fullName || actor.username, before, after
            }], { session }))[0];
            return { invoice, adjustment };
        });
        return res.json({ success: true, message: 'Đã điều chỉnh hóa đơn và cập nhật công nợ', data: result });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Yêu cầu hoàn tiền đã được xử lý. Vui lòng tải lại hóa đơn.' });
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể điều chỉnh hóa đơn' });
    }
};

// Bổ sung một khoản có tên cho nhiều hóa đơn đã lập trong cùng kỳ.
// Dùng khi trường phát sinh khoản chung sau khi đã lập học phí ban đầu.
const addBulkInvoiceItem = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const body = req.body || {};
        const { period, classroomId, name, amount, reason } = body;
        if (typeof period !== 'string' || !PERIOD_PATTERN.test(period.trim())) return res.status(400).json({ message: 'Kỳ thu phải có dạng MM-YYYY' });
        if (classroomId && !isValidObjectId(classroomId)) return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        if (classroomId) {
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id campus campusCode').lean();
            if (!classroom) return res.status(404).json({ message: 'Không tìm thấy lớp học' });
            assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
        } else if (body.campusCode || body.campus) {
            assertCampusWriteAccess(req, body.campusCode || body.campus);
        }
        if (typeof name !== 'string') return res.status(422).json({ message: 'Tên khoản thu bổ sung phải là chuỗi ký tự hợp lệ' });
        if (reason !== undefined && reason !== null && typeof reason !== 'string') {
            return res.status(422).json({ message: 'Lý do bổ sung phải là chuỗi ký tự hợp lệ' });
        }
        const [item] = validateAdditionalItems([{ name, amount }]);
        const normalizedReason = (typeof reason === 'string' && reason.trim()) ? reason.trim() : `Bổ sung khoản thu: ${item.name}`;
        if (normalizedReason.length < 5 || normalizedReason.length > 1000) return res.status(422).json({ message: 'Lý do bổ sung phải có từ 5 đến 1000 ký tự' });
        const filter = { period, status: { $ne: 'cancelled' }, ...tenantFilter };
        if (classroomId) {
            filter.classroomId = classroomId;
        } else {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter, {
                requestedCampus: body.campusCode || body.campus || ''
            });
            if (scopedClassIds !== null) {
                filter.classroomId = { $in: scopedClassIds };
            }
        }

        const result = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant'].includes(actor.role)) {
                const err = new Error('Người dùng không có quyền bổ sung khoản thu hoặc tài khoản đã bị khóa');
                err.statusCode = 403;
                throw err;
            }
            await lockOpenPeriod(fromPeriod(period), session, req);
            const invoices = await TuitionFee.find(filter).session(session).lean();
            if (!invoices.length) throw Object.assign(new Error('Không có hóa đơn đang hiệu lực phù hợp để bổ sung khoản thu'), { statusCode: 404 });
            const adjustments = [];
            const bulkOps = [];
            for (const invoice of invoices) {
                const before = { totalAmount: invoice.totalAmount, paidAmount: invoice.paidAmount, status: invoice.status };
                const nextTotal = invoice.totalAmount + item.amount;
                const nextStatus = invoice.paidAmount >= nextTotal ? 'paid' : (invoice.paidAmount > 0 ? 'partial' : 'unpaid');
                bulkOps.push({
                    updateOne: {
                        filter: { _id: invoice._id, ...tenantFilter },
                        update: {
                            $push: { additionalItems: item },
                            $set: { totalAmount: nextTotal, status: nextStatus }
                        }
                    }
                });
                adjustments.push({
                    ...(tenantId ? { tenantId } : { tenantId: null }),
                    invoiceId: invoice._id, type: 'surcharge', amount: item.amount, reason: normalizedReason,
                    recordedBy: actor._id, recordedByName: actor.profile?.fullName || actor.username,
                    before, after: { totalAmount: nextTotal, paidAmount: invoice.paidAmount, status: nextStatus }
                });
            }
            await TuitionFee.bulkWrite(bulkOps, { session });
            await InvoiceAdjustment.insertMany(adjustments, { session });
            return { invoiceCount: invoices.length, totalAdded: invoices.length * item.amount };
        });
        return res.json({ success: true, message: `Đã thêm “${item.name}” vào ${result.invoiceCount} hóa đơn`, data: result });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.message || 'Không thể bổ sung khoản thu hàng loạt' });
    }
};

/**
 * Ghi phiếu chi vận hành trực tiếp 1 bước dành cho Ban Giám hiệu / Quản trị trường (`admin`, `principal`):
 * Tạo đồng bộ đề nghị đã duyệt + phiếu chi vận hành ghi thẳng vào sổ quỹ trong cùng 1 MongoDB Transaction.
 */
const recordDirectOperatingExpense = async (req, res) => {
    const rejectExpense = (msg, statusCode = 422) => {
        const err = new Error(msg);
        err.statusCode = statusCode;
        throw err;
    };
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolved = resolveTenantContext(req);
        const body = req.body || {};
        const { category, paidAt, method } = body;
        if (typeof body.payee !== 'string') rejectExpense('Đơn vị/người nhận tiền phải là chuỗi ký tự hợp lệ');
        if (typeof body.description !== 'string') rejectExpense('Nội dung chi phải là chuỗi ký tự hợp lệ');
        if (typeof body.documentNumber !== 'string') rejectExpense('Số chứng từ chi phải là chuỗi ký tự hợp lệ');
        if (body.transactionRef !== undefined && body.transactionRef !== null && typeof body.transactionRef !== 'string') {
            rejectExpense('Mã giao dịch ngân hàng phải là chuỗi ký tự hợp lệ');
        }
        if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
            rejectExpense('Ghi chú phải là chuỗi ký tự hợp lệ');
        }
        const rawHeaderIdem = req.get('Idempotency-Key');
        if (rawHeaderIdem === undefined && body.idempotencyKey !== undefined && body.idempotencyKey !== null && typeof body.idempotencyKey !== 'string') {
            rejectExpense('Mã yêu cầu chống ghi trùng không hợp lệ', 400);
        }

        const payee = body.payee.trim();
        const description = body.description.trim();
        const amount = (typeof body.amount === 'boolean' || body.amount === '' || body.amount === null || typeof body.amount === 'object')
            ? NaN
            : Number(body.amount);
        const documentNumber = body.documentNumber.trim();
        const transactionRef = method === 'cash' ? '' : (typeof body.transactionRef === 'string' ? body.transactionRef.trim() : '');
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        const idempotencyKey = typeof rawHeaderIdem === 'string' && rawHeaderIdem.trim()
            ? rawHeaderIdem.trim()
            : (typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '');

        if (!['utilities', 'rent', 'maintenance', 'services', 'other'].includes(category)) rejectExpense('Nhóm chi không hợp lệ');
        if (!payee || payee.length > 160) rejectExpense('Nhập đơn vị/người nhận tiền (tối đa 160 ký tự)');
        if (!description || description.length > 500) rejectExpense('Nhập nội dung chi (tối đa 500 ký tự)');
        if (!Number.isSafeInteger(amount) || amount <= 0) rejectExpense('Số tiền chi phải là số nguyên VND dương');
        if (typeof paidAt !== 'string' || !isValidWorkDate(paidAt) || paidAt > getWorkDate()) rejectExpense('Ngày chi không hợp lệ hoặc ở tương lai');
        if (!['cash', 'bank_transfer'].includes(method)) rejectExpense('Phương thức chi không hợp lệ');
        if (!documentNumber || documentNumber.length > 120) rejectExpense('Cần nhập số chứng từ chi (tối đa 120 ký tự)');
        if (transactionRef.length > 120 || (method === 'bank_transfer' && !transactionRef)) rejectExpense('Chuyển khoản cần mã giao dịch ngân hàng (tối đa 120 ký tự)');
        if (note.length > 500) rejectExpense('Ghi chú tối đa 500 ký tự');
        if (!idempotencyKey || idempotencyKey.length > 100) rejectExpense('Thiếu mã yêu cầu chống ghi trùng hoặc vượt quá 100 ký tự', 400);

        const result = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'principal'].includes(actor.role)) {
                rejectExpense('Chỉ Hiệu trưởng hoặc Quản trị trường mới được ghi phiếu chi trực tiếp 1 bước', 403);
            }
            const existingExpense = await OperatingExpense.findOne({ idempotencyKey, ...tenantFilter }).session(session);
            if (existingExpense) {
                return { expense: existingExpense, replayed: true };
            }

            await lockOpenPeriod(paidAt.slice(0, 7), session, req);
            const actorDisplayName = actor.profile?.fullName || actor.username;
            const now = new Date();
            const paidDateObj = new Date(`${paidAt}T05:00:00.000Z`);

            const reqPayload = {
                ...(resolved.isSaaS ? { tenantId: resolved.tenantId } : {}),
                category,
                payee,
                description,
                amount,
                status: 'paid',
                requestKey: `DIRECT:${idempotencyKey}`.slice(0, 120),
                requestedBy: actor._id,
                requestedByName: actorDisplayName,
                reviewedBy: actor._id,
                reviewedByName: actorDisplayName,
                reviewedAt: now,
                reviewNote: 'Ghi phiếu chi trực tiếp bởi Ban Giám hiệu',
                paidBy: actor._id,
                paidByName: actorDisplayName,
                paidAt: paidDateObj,
                paymentKey: idempotencyKey
            };
            const [createdReq] = await OperatingExpenseRequest.create([reqPayload], { session });

            const expensePayload = {
                ...(resolved.isSaaS ? { tenantId: resolved.tenantId } : {}),
                category,
                payee,
                description,
                amount,
                paidAt: paidDateObj,
                method,
                transactionRef: transactionRef || undefined,
                documentNumber,
                approvalReference: `DX-${createdReq._id}`,
                approvalRequestId: createdReq._id,
                note,
                idempotencyKey,
                recordedBy: actor._id,
                recordedByName: actorDisplayName
            };
            const [createdExpense] = await OperatingExpense.create([expensePayload], { session });
            createdReq.expenseId = createdExpense._id;
            await createdReq.save({ session });

            return { expense: createdExpense, replayed: false };
        });

        return res.status(result.replayed ? 200 : 201).json({
            success: true,
            message: result.replayed ? 'Phiếu chi đã được ghi nhận trước đó' : 'Đã tạo, phê duyệt và ghi phiếu chi vận hành trực tiếp vào sổ quỹ',
            data: result.expense
        });
    } catch (err) {
        if (err.name === 'ValidationError') {
            const firstMsg = Object.values(err.errors || {})[0]?.message;
            return res.status(422).json({ message: firstMsg || 'Dữ liệu phiếu chi vận hành không hợp lệ' });
        }
        if (err.code === 11000 || err.hasErrorLabel?.('TransientTransactionError')) {
            return res.status(409).json({ message: 'Số chứng từ chi hoặc mã giao dịch ngân hàng bị trùng lặp. Vui lòng kiểm tra lại.' });
        }
        return res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Không thể ghi phiếu chi vận hành trực tiếp' });
    }
};

const getInvoiceAdjustments = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID hóa đơn không hợp lệ' });
        const invoice = await TuitionFee.findOne({ _id: id, ...tenantFilter }).select('studentId classroomId tenantId');
        if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn' });
        if (!await invoiceScope(req, invoice)) return res.status(403).json({ message: 'Bạn không có quyền xem lịch sử điều chỉnh' });
        const fields = req.user.role === 'parent' ? 'type amount reason paidAt createdAt' : undefined;
        const data = await InvoiceAdjustment.find({ invoiceId: id, ...tenantFilter }).select(fields).sort({ createdAt: -1 });
        return res.json({ success: true, data });
    } catch (err) { return res.status(err.statusCode || 500).json({ message: 'Không thể lấy lịch sử điều chỉnh' }); }
};

module.exports = {
    getFeeSchedules,
    saveFeeSchedule,
    deleteFeeSchedule,
    createTuitionFee,
    createBulkTuitionFees,
    previewBulkTuitionFees,
    makePayment,
    getTuitionByStudent,
    getTuitionByClass,
    getInvoices,
    getDebtReport,
    sendDebtReminders,
    notifyBillingPeriod,
    getPaymentsByInvoice,
    getReceipt,
    cancelTuitionFee,
    adjustTuitionFee,
    addBulkInvoiceItem,
    getInvoiceAdjustments,
    getFinanceClassrooms,
    getFinanceStudents,
    getAccountingProcurementOverview,
    recordDirectOperatingExpense
};
