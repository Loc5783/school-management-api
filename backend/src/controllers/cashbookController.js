const { createHash } = require('crypto');
const Payment = require('../models/zone4_finance/Payment');
const InvoiceAdjustment = require('../models/zone4_finance/InvoiceAdjustment');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const PurchaseExpense = require('../models/zone4_finance/PurchaseExpense');
const OperatingExpense = require('../models/zone4_finance/OperatingExpense');
const Payroll = require('../models/zone2_hr/Payroll');
const Employee = require('../models/zone2_hr/Employee');
const Classroom = require('../models/zone3_school/Classroom');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const DailyCashReconciliation = require('../models/zone4_finance/DailyCashReconciliation');
const User = require('../models/zone1_system/User');
const { addWorkDays, getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { runStudentTransaction } = require('../services/studentCoreService');
const { lockOpenPeriod } = require('../services/accountingPeriodService');
const { buildTenantFilter, resolveTenantContext, assertTenantContext } = require('../services/tenantFilterService');
const {
    recordMatchesCampus,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus
} = require('../services/campusScopeService');

const keys = ['cashIn', 'cashOut', 'bankIn', 'bankOut', 'walletIn', 'walletOut'];
const emptyTotals = () => Object.fromEntries(keys.map((key) => [key, 0]));
const moneyValue = (value) => Number(value) || 0;
const bad = (message, statusCode = 422) => { const error = new Error(message); error.statusCode = statusCode; throw error; };

const getTenantFilter = (context) => {
    if (context === null || context === undefined) {
        return { tenantId: null };
    }
    const resolved = resolveTenantContext(context);
    if (!resolved.isValid) {
        throw Object.assign(new Error('Ngữ cảnh tenant không hợp lệ hoặc bị thiếu'), {
            statusCode: 403,
            code: 'INVALID_TENANT_CONTEXT'
        });
    }
    return resolved.isSaaS ? { tenantId: resolved.tenantId } : { tenantId: null };
};

const validRange = (from, to) => isValidWorkDate(from) && isValidWorkDate(to) && from <= to
    && (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 <= 30;

const resolveCampusUserAndEntityScope = async (tenantFilter, targetCampus, session = null) => {
    const campusCond = buildCampusMongoCondition(targetCampus);
    const run = async () => {
        const [classes, allEmpsWithUser, campusEmps, campusProcReqs, allUsers] = await Promise.all([
            Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').session(session).lean(),
            Employee.find({ ...tenantFilter, userId: { $ne: null } }).select('userId campus campusCode').session(session).lean(),
            Employee.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id userId').session(session).lean(),
            ProcurementRequest.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').session(session).lean(),
            User.find({ ...tenantFilter }).select('_id employeeInfo.campus employeeInfo.campusCode').session(session).lean()
        ]);
        const empByUid = new Map(allEmpsWithUser.map((e) => [String(e.userId), e]));
        const scopedUserIds = [];
        for (const u of allUsers) {
            const linked = empByUid.get(String(u._id));
            const cName = linked?.campus || u.employeeInfo?.campus || '';
            const cCode = linked?.campusCode || u.employeeInfo?.campusCode || '';
            if (recordMatchesCampus(targetCampus, cName, cCode)) {
                scopedUserIds.push(u._id);
            }
        }
        const procReqIds = campusProcReqs.map((r) => r._id);
        const campusPos = procReqIds.length
            ? await PurchaseOrder.find({ ...tenantFilter, requestId: { $in: procReqIds } }).select('_id').session(session).lean()
            : [];
        return {
            classroomIds: classes.map((c) => c._id),
            employeeIds: campusEmps.map((e) => e._id),
            userIds: scopedUserIds,
            purchaseOrderIds: campusPos.map((po) => po._id)
        };
    };
    return run();
};

const loadEntries = async (from, to, session = null, context = null, options = {}) => {
    const range = { $gte: startOfWorkDate(from), $lt: startOfWorkDate(addWorkDays(to, 1)) };
    const tenantFilter = getTenantFilter(context);
    const targetCampus = !options.schoolWide && context?.user
        ? resolveEffectiveReadCampus(context)
        : null;
    const campusEntities = targetCampus
        ? await resolveCampusUserAndEntityScope(tenantFilter, targetCampus, session)
        : null;

    const purchaseFilter = campusEntities
        ? { ...tenantFilter, paidAt: range, orderId: { $in: campusEntities.purchaseOrderIds } }
        : { ...tenantFilter, paidAt: range };
    const opExpFilter = campusEntities
        ? { ...tenantFilter, paidAt: range, recordedBy: { $in: campusEntities.userIds } }
        : { ...tenantFilter, paidAt: range };
    const payrollFilter = campusEntities
        ? { ...tenantFilter, status: 'paid', paidAt: range, employeeId: { $in: campusEntities.employeeIds } }
        : { ...tenantFilter, status: 'paid', paidAt: range };

    const sources = [
        () => Payment.find({ ...tenantFilter, paidAt: range }).select('_id invoiceId amount paidAt method txnRef receiptNumber').session(session).lean(),
        () => InvoiceAdjustment.find({ ...tenantFilter, type: 'refund', paidAt: range }).select('_id invoiceId amount paidAt method transactionRef documentNumber').session(session).lean(),
        () => PurchaseExpense.find(purchaseFilter).select('_id orderCode supplierName amount paidAt method transactionRef documentNumber').session(session).lean(),
        () => OperatingExpense.find(opExpFilter).select('_id category payee description amount paidAt method transactionRef documentNumber approvalReference').session(session).lean(),
        () => Payroll.find(payrollFilter).select('_id employeeName month year netSalary paidAt paymentMethod paymentReference').session(session).lean()
    ];
    const [rawPayments, rawRefunds, expenses, operatingExpenses, payrolls] = session
        ? await sources.reduce(async (previous, source) => [...await previous, await source()], Promise.resolve([]))
        : await Promise.all(sources.map((source) => source()));
    const invoiceIds = [...new Set([...rawPayments, ...rawRefunds].map((item) => String(item.invoiceId)))];
    const invoiceQuery = {
        ...tenantFilter,
        _id: { $in: invoiceIds },
        ...(campusEntities ? { classroomId: { $in: campusEntities.classroomIds } } : {})
    };
    const invoices = invoiceIds.length ? await TuitionFee.find(invoiceQuery).select('_id studentName className period').session(session).lean() : [];
    const invoiceById = new Map(invoices.map((item) => [String(item._id), item]));
    const payments = campusEntities ? rawPayments.filter((item) => invoiceById.has(String(item.invoiceId))) : rawPayments;
    const refunds = campusEntities ? rawRefunds.filter((item) => invoiceById.has(String(item.invoiceId))) : rawRefunds;
    const rows = [
        ...payments.map((item) => {
            const invoice = invoiceById.get(String(item.invoiceId));
            return { id: item._id, source: 'tuition', direction: 'in', paidAt: item.paidAt, amount: item.amount,
                method: item.method, reference: item.txnRef || '', documentNumber: item.receiptNumber || '',
                party: invoice ? `${invoice.studentName} · ${invoice.className}` : 'Hóa đơn không còn tồn tại',
                period: invoice?.period || '', issue: !invoice ? 'Thiếu hóa đơn nguồn' : item.method !== 'cash' && !item.txnRef ? 'Thiếu mã giao dịch' : '' };
        }),
        ...refunds.map((item) => {
            const invoice = invoiceById.get(String(item.invoiceId));
            return { id: item._id, source: 'tuition_refund', direction: 'out', paidAt: item.paidAt, amount: item.amount,
                method: item.method || 'unknown', reference: item.transactionRef || '', documentNumber: item.documentNumber || '',
                party: invoice ? `${invoice.studentName} · ${invoice.className}` : 'Hóa đơn không còn tồn tại',
                period: invoice?.period || '', issue: !invoice ? 'Thiếu hóa đơn nguồn' : !item.documentNumber ? 'Thiếu chứng từ hoàn tiền' : item.method === 'bank_transfer' && !item.transactionRef ? 'Thiếu mã giao dịch' : '' };
        }),
        ...expenses.map((item) => ({ id: item._id, source: 'purchase', direction: 'out', paidAt: item.paidAt,
            amount: item.amount, method: item.method, reference: item.transactionRef || '', documentNumber: item.documentNumber,
            party: `${item.orderCode} · ${item.supplierName}`, issue: item.method === 'bank_transfer' && !item.transactionRef ? 'Thiếu mã giao dịch' : '' })),
        ...operatingExpenses.map((item) => ({ id: item._id, source: 'operating', direction: 'out', paidAt: item.paidAt,
            amount: item.amount, method: item.method, reference: item.transactionRef || '', documentNumber: item.documentNumber,
            party: `${item.payee} · ${item.description}`, category: item.category,
            issue: !item.documentNumber || !item.approvalReference ? 'Thiếu chứng từ/căn cứ chi' : item.method === 'bank_transfer' && !item.transactionRef ? 'Thiếu mã giao dịch' : '' })),
        ...payrolls.map((item) => ({ id: item._id, source: 'payroll', direction: 'out', paidAt: item.paidAt,
            amount: item.netSalary, method: item.paymentMethod || 'unknown', reference: item.paymentReference || '',
            documentNumber: item.paymentReference || '', party: `${item.employeeName} · lương ${item.month}/${item.year}`,
            issue: !item.paymentMethod || !item.paymentReference ? 'Phiếu lương cũ thiếu thông tin chi trả' : '' }))
    ];
    rows.sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt) || String(b.id).localeCompare(String(a.id)));
    const daily = new Map();
    for (const row of rows) {
        const day = getWorkDate(row.paidAt);
        if (!daily.has(day)) daily.set(day, { workDate: day, ...emptyTotals(), unknownAmount: 0, issues: 0, count: 0, sourceTokens: [] });
        const totals = daily.get(day);
        totals.sourceTokens.push(`${row.source}:${row.id}:${row.amount}:${row.method}:${row.reference}`);
        const methodPrefix = row.method === 'cash' ? 'cash' : row.method === 'bank_transfer' ? 'bank' : row.method === 'ewallet' ? 'wallet' : '';
        if (methodPrefix) totals[`${methodPrefix}${row.direction === 'in' ? 'In' : 'Out'}`] += moneyValue(row.amount);
        else totals.unknownAmount += moneyValue(row.amount);
        totals.count += 1;
        if (row.issue) totals.issues += 1;
    }
    for (const totals of daily.values()) {
        totals.sourceSignature = createHash('sha256').update(totals.sourceTokens.sort().join('|')).digest('hex');
        delete totals.sourceTokens;
    }
    const overall = { ...emptyTotals(), unknownAmount: 0, issues: 0, count: 0 };
    for (const item of daily.values()) for (const key of [...keys, 'unknownAmount', 'issues', 'count']) overall[key] += item[key];
    return { rows, daily: [...daily.values()].sort((a, b) => b.workDate.localeCompare(a.workDate)), overall };
};

const statusOf = (record, todayBook) => {
    if (!record) return 'not_recorded';
    if (record.sourceSignature !== todayBook.sourceSignature || keys.some((key) => moneyValue(record.bookSnapshot?.[key]) !== moneyValue(todayBook[key]))) return 'stale';
    if (todayBook.unknownAmount || todayBook.issues) return 'needs_review';
    return keys.every((key) => moneyValue(record.actual?.[key]) === moneyValue(todayBook[key])) ? 'matched' : 'difference';
};

const getCashbookData = async ({ from, to, context = null, session = null }) => {
    const validFrom = String(from || getWorkDate());
    const validTo = String(to || validFrom);
    if (!validRange(validFrom, validTo)) {
        bad('Chọn khoảng ngày hợp lệ, tối đa 31 ngày', 422);
    }
    const tenantFilter = getTenantFilter(context);
    const [{ rows, daily, overall }, records] = await Promise.all([
        loadEntries(validFrom, validTo, session, context),
        DailyCashReconciliation.find({ ...tenantFilter, workDate: { $gte: validFrom, $lte: validTo } }).session(session).lean()
    ]);
    const byDate = new Map(records.map((item) => [item.workDate, item]));
    const dates = [];
    for (let day = validFrom; day <= validTo; day = addWorkDays(day, 1)) {
        const book = daily.find((item) => item.workDate === day) || {
            workDate: day, ...emptyTotals(), unknownAmount: 0, issues: 0, count: 0,
            sourceSignature: createHash('sha256').update('').digest('hex')
        };
        const record = byDate.get(day);
        dates.push({
            ...book,
            reconciliation: record ? {
                _id: record._id, actual: record.actual, bookSnapshot: record.bookSnapshot,
                evidenceReference: record.evidenceReference, note: record.note, revision: record.revision,
                recordedByName: record.recordedByName, updatedAt: record.updatedAt, history: record.history,
                status: statusOf(record, book)
            } : null
        });
    }
    return {
        rows,
        daily: dates.reverse(),
        overall,
        from: validFrom,
        to: validTo
    };
};

const getCashbook = async (req, res) => {
    try {
        assertTenantContext(req);
        const from = String(req.query.from || getWorkDate());
        const to = String(req.query.to || from);
        const page = Number(req.query.page || 1);
        if (!validRange(from, to)) return res.status(422).json({ message: 'Chọn khoảng ngày hợp lệ, tối đa 31 ngày' });
        if (!Number.isInteger(page) || page < 1) return res.status(422).json({ message: 'Trang không hợp lệ' });
        const { rows, daily, overall } = await getCashbookData({ from, to, context: req });
        return res.json({ success: true, data: rows.slice((page - 1) * 20, page * 20), daily, overall,
            pagination: { page, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / 20)) } });
    } catch (error) { return res.status(error.statusCode || 500).json({ message: error.message || 'Không thể tải sổ đối soát' }); }
};

const saveDailyReconciliation = async (req, res) => {
    try {
        assertTenantContext(req);
        if (getReqCampusContext(req).isBranchLocked) {
            return res.status(403).json({
                code: 'CAMPUS_RECONCILIATION_FORBIDDEN',
                message: 'Chỉ Kế toán trưởng hoặc Ban Giám hiệu Cơ sở chính mới có quyền chốt đối soát sổ quỹ tổng toàn trường'
            });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const resolvedTenant = resolveTenantContext(req);
        const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;

        const workDate = String(req.body.workDate || '');
        if (!isValidWorkDate(workDate) || workDate > getWorkDate()) bad('Ngày đối soát không hợp lệ hoặc ở tương lai');
        const evidenceReference = String(req.body.evidenceReference || '').trim();
        const note = String(req.body.note || '').trim();
        const changeReason = String(req.body.changeReason || '').trim();
        if (!evidenceReference || evidenceReference.length > 120) bad('Cần mã sao kê hoặc chứng từ đối chiếu (tối đa 120 ký tự)');
        if (note.length > 1000) bad('Ghi chú tối đa 1000 ký tự');
        const actual = {};
        for (const key of keys) {
            const amount = Number(req.body.actual?.[key]);
            if (!Number.isSafeInteger(amount) || amount < 0) bad(`Số đối chiếu ${key} phải là số nguyên không âm`);
            actual[key] = amount;
        }
        const expectedRevision = Number(req.body.expectedRevision || 0);
        if (!Number.isInteger(expectedRevision) || expectedRevision < 0) bad('Phiên bản đối soát không hợp lệ');
        if (expectedRevision > 0 && (changeReason.length < 5 || changeReason.length > 500)) bad('Sửa đối soát cần ghi lý do từ 5 đến 500 ký tự');

        const result = await runStudentTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'accountant', 'principal'].includes(actor.role)) {
                bad('Người dùng không có quyền đối soát sổ quỹ hoặc tài khoản đã bị khóa', 403);
            }
            await lockOpenPeriod(workDate.slice(0, 7), session, req);
            const { daily } = await loadEntries(workDate, workDate, session, req, { schoolWide: true });
            const book = daily[0] || { ...emptyTotals(), unknownAmount: 0, issues: 0,
                sourceSignature: createHash('sha256').update('').digest('hex') };
            const bookSnapshot = Object.fromEntries(keys.map((key) => [key, book[key]]));
            const actorName = actor.profile?.fullName || actor.username;
            const historyEntry = { revision: expectedRevision + 1, actual, bookSnapshot, sourceSignature: book.sourceSignature, evidenceReference, note,
                changedBy: actor._id, changedByName: actorName, changedAt: new Date(), changeReason };
            let record;
            if (expectedRevision === 0) {
                [record] = await DailyCashReconciliation.create([{
                    ...(tenantId ? { tenantId } : { tenantId: null }),
                    workDate, actual, bookSnapshot, sourceSignature: book.sourceSignature, evidenceReference, note,
                    revision: 1, recordedBy: actor._id, recordedByName: actorName, history: [historyEntry] }], { session });
            } else {
                record = await DailyCashReconciliation.findOneAndUpdate({ ...tenantFilter, workDate, revision: expectedRevision }, {
                    $set: { actual, bookSnapshot, sourceSignature: book.sourceSignature, evidenceReference, note, revision: expectedRevision + 1,
                        recordedBy: actor._id, recordedByName: actorName }, $push: { history: historyEntry }
                }, { returnDocument: 'after', runValidators: true, session });
                if (!record) bad('Bản đối soát đã thay đổi. Hãy tải lại trước khi sửa.', 409);
            }
            return { revision: record.revision, status: statusOf(record, book) };
        });
        return res.json({ success: true, data: result,
            message: 'Đã lưu số đối chiếu thủ công. Chưa xác minh tự động với ngân hàng.' });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Ngày này đã có bản đối soát hoặc xung đột hệ thống. Hãy tải lại.' });
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể lưu đối soát' });
    }
};

module.exports = { getCashbook, saveDailyReconciliation, loadEntries, statusOf, getCashbookData };
