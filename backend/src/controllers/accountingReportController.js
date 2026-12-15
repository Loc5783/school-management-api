const TuitionFee = require('../models/zone4_finance/TuitionFee');
const Payroll = require('../models/zone2_hr/Payroll');
const Employee = require('../models/zone2_hr/Employee');
const Classroom = require('../models/zone3_school/Classroom');
const DailyCashReconciliation = require('../models/zone4_finance/DailyCashReconciliation');
const { loadEntries, statusOf } = require('./cashbookController');
const { getWorkDate } = require('../utils/dateHelpers');
const { resolveTenantContext, assertTenantContext } = require('../services/tenantFilterService');
const {
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus
} = require('../services/campusScopeService');

const monthPattern = /^(20\d{2})-(0[1-9]|1[0-2])$/;
const sum = (items, field) => items.reduce((value, item) => value + (Number(item[field]) || 0), 0);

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

const buildAccountingReport = async (month, session = null, context = null, options = {}) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const period = `${String(monthNumber).padStart(2, '0')}-${year}`;
    const from = `${month}-01`;
    const to = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
    const tenantFilter = getTenantFilter(context);
    const targetCampus = !options.schoolWide && context?.user
        ? resolveEffectiveReadCampus(context)
        : null;

    let classFilter = {};
    let payrollEmpFilter = {};
    if (targetCampus) {
        const campusCond = buildCampusMongoCondition(targetCampus);
        const [campusClasses, campusEmployees] = session
            ? [
                await Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').session(session).lean(),
                await Employee.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').session(session).lean()
            ]
            : await Promise.all([
                Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean(),
                Employee.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean()
            ]);
        classFilter = { classroomId: { $in: campusClasses.map((c) => c._id) } };
        payrollEmpFilter = { employeeId: { $in: campusEmployees.map((e) => e._id) } };
    }

    const sources = [
        () => TuitionFee.find({ ...tenantFilter, ...classFilter, period, status: { $ne: 'cancelled' } }).select('classroomId className totalAmount paidAmount dueDate status').session(session).lean(),
        () => Payroll.find({ ...tenantFilter, ...payrollEmpFilter, month: monthNumber, year }).select('status netSalary').session(session).lean(),
        () => loadEntries(from, to, session, context, options),
        () => DailyCashReconciliation.find({ ...tenantFilter, workDate: { $gte: from, $lte: to } }).select('workDate actual bookSnapshot sourceSignature').session(session).lean()
    ];
    const [invoices, payrolls, cashbook, reconciliations] = session
        ? await sources.reduce(async (previous, source) => [...await previous, await source()], Promise.resolve([]))
        : await Promise.all(sources.map((source) => source()));
    const overdueBefore = new Date(`${getWorkDate()}T00:00:00.000Z`);
    const classMap = new Map();
    for (const invoice of invoices) {
        const key = String(invoice.classroomId);
        if (!classMap.has(key)) classMap.set(key, { classroomId: invoice.classroomId, className: invoice.className, invoices: 0, billed: 0, paidToDate: 0, remaining: 0 });
        const item = classMap.get(key);
        item.invoices += 1; item.billed += Number(invoice.totalAmount) || 0;
        item.paidToDate += Number(invoice.paidAmount) || 0;
        item.remaining += Math.max(0, (Number(invoice.totalAmount) || 0) - (Number(invoice.paidAmount) || 0));
    }
    const tuitionIncome = cashbook.rows.filter((row) => row.source === 'tuition').reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const tuitionRefundOutflow = cashbook.rows.filter((row) => row.source === 'tuition_refund').reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const purchaseOutflow = cashbook.rows.filter((row) => row.source === 'purchase').reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const operatingOutflow = cashbook.rows.filter((row) => row.source === 'operating').reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const payrollOutflow = cashbook.rows.filter((row) => row.source === 'payroll').reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const recordedByDate = new Map(reconciliations.map((item) => [item.workDate, item]));
    const reconciliation = { matched: 0, difference: 0, stale: 0, needs_review: 0, not_recorded: 0 };
    for (const day of cashbook.daily) reconciliation[statusOf(recordedByDate.get(day.workDate), day)] += 1;
    const totalBilled = sum(invoices, 'totalAmount');
    const totalPaidToDate = sum(invoices, 'paidAmount');
    return {
        month, period, generatedAt: new Date(),
        invoicePeriod: { count: invoices.length, billed: totalBilled, paidToDate: totalPaidToDate,
            remaining: invoices.reduce((total, item) => total + Math.max(0, item.totalAmount - item.paidAmount), 0),
            overdue: invoices.reduce((total, item) => total + (item.dueDate < overdueBefore ? Math.max(0, item.totalAmount - item.paidAmount) : 0), 0),
            byClass: [...classMap.values()].sort((a, b) => a.className.localeCompare(b.className, 'vi')) },
        payrollPeriod: { count: payrolls.length, totalNet: sum(payrolls, 'netSalary'),
            byStatus: Object.fromEntries(['draft', 'reviewed', 'confirmed', 'paid'].map((status) => [status, {
                count: payrolls.filter((item) => item.status === status).length,
                amount: payrolls.filter((item) => item.status === status).reduce((total, item) => total + (Number(item.netSalary) || 0), 0)
            }])) },
        cashFlow: { tuitionIncome, tuitionRefundOutflow, purchaseOutflow, operatingOutflow, payrollOutflow,
            recordedNet: tuitionIncome - tuitionRefundOutflow - purchaseOutflow - operatingOutflow - payrollOutflow,
            byMethod: cashbook.overall, daily: cashbook.daily, reconciliation }
    };
};

const getAccountingReport = async (req, res) => {
    const month = String(req.query.month || '');
    if (!monthPattern.test(month)) return res.status(400).json({ message: 'Tháng báo cáo phải có dạng YYYY-MM' });
    try {
        assertTenantContext(req);
        return res.json({ success: true, data: await buildAccountingReport(month, null, req) });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tổng hợp báo cáo kế toán' });
    }
};

module.exports = { getAccountingReport, buildAccountingReport };
