'use strict';

/**
 * @fileoverview Dịch vụ nghiệp vụ Sổ quỹ & Đối soát Thu – Chi Ngày (`cashbook.service`).
 *
 * Đảm nhận:
 * - Tổng hợp dòng tiền thực tế theo `tenantId` và phạm vi phân hiệu (`campusScopeService`) không dính N+1 query.
 * - Tính chữ ký băm (`sourceSignature`) để phát hiện ngay khi sổ nội bộ có biến động sau thời điểm chốt đối soát (`stale`).
 * - Điều phối giao dịch ACID (`runStudentTransaction` + khóa kỳ kế toán `lockOpenPeriod`) khi lưu đối soát ngày.
 */

const { createHash } = require('crypto');
const Payment = require('../../../models/zone4_finance/Payment');
const InvoiceAdjustment = require('../../../models/zone4_finance/InvoiceAdjustment');
const TuitionFee = require('../../../models/zone4_finance/TuitionFee');
const PurchaseExpense = require('../../../models/zone4_finance/PurchaseExpense');
const OperatingExpense = require('../../../models/zone4_finance/OperatingExpense');
const DailyCashReconciliation = require('../../../models/zone4_finance/DailyCashReconciliation');
const Payroll = require('../../../models/zone2_hr/Payroll');
const User = require('../../../models/zone1_system/User');
const { addWorkDays, getWorkDate, startOfWorkDate } = require('../../../utils/dateHelpers');
const { runStudentTransaction } = require('../../../services/studentCoreService');
const { lockOpenPeriod } = require('../../../services/accountingPeriodService');
const { buildTenantFilter, resolveTenantContext } = require('../../../services/tenantFilterService');
const { resolveEffectiveReadCampus } = require('../../../services/campusScopeService');
const {
  CASHFLOW_KEYS,
  RECONCILIATION_STATUS,
  ALLOWED_RECONCILIATION_ROLES
} = require('../cashbook.constants');
const { createValidationError, isValidCashbookDateRange } = require('../cashbook.validator');
const { resolveCampusUserAndEntityScope, mapCashflowRows } = require('./cashbookRowMapper');

const buildEmptyTotals = () => Object.fromEntries(CASHFLOW_KEYS.map((key) => [key, 0]));
const toMoneyNumber = (value) => Number(value) || 0;

const resolveCashbookTenantFilter = (context) => {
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

/**
 * Tải và tổng hợp các bút toán dòng tiền thực thu/chi trong khoảng ngày `from..to`.
 *
 * @param {string} from - Ngày bắt đầu (`YYYY-MM-DD`)
 * @param {string} to - Ngày kết thúc (`YYYY-MM-DD`)
 * @param {import('mongoose').ClientSession | null} [session=null] - Phiên giao dịch MongoDB (nếu có)
 * @param {Object | null} [context=null] - Ngữ cảnh request chứa `{ user, tenant }`
 * @param {{ schoolWide?: boolean }} [options={}] - Cờ ép tổng hợp toàn trường khi chốt sổ tổng
 * @returns {Promise<{ rows: Array<Object>, daily: Array<Object>, overall: Object }>}
 */
const loadEntries = async (from, to, session = null, context = null, options = {}) => {
  // Bước 1: Xác định bộ lọc trường (tenantId) và phân hiệu (campusId)
  const range = { $gte: startOfWorkDate(from), $lt: startOfWorkDate(addWorkDays(to, 1)) };
  const tenantFilter = resolveCashbookTenantFilter(context);
  const targetCampus = !options.schoolWide && context?.user ? resolveEffectiveReadCampus(context) : null;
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

  // Bước 2: Tải dữ liệu từ 5 nguồn chứng từ (tuần tự nếu gắn session Transaction, song song nếu chỉ đọc)
  const sources = [
    () => Payment.find({ ...tenantFilter, paidAt: range }).select('_id invoiceId amount paidAt method txnRef receiptNumber').session(session).lean(),
    () => InvoiceAdjustment.find({ ...tenantFilter, type: 'refund', paidAt: range }).select('_id invoiceId amount paidAt method transactionRef documentNumber').session(session).lean(),
    () => PurchaseExpense.find(purchaseFilter).select('_id orderCode supplierName amount paidAt method transactionRef documentNumber').session(session).lean(),
    () => OperatingExpense.find(opExpFilter).select('_id category payee description amount paidAt method transactionRef documentNumber approvalReference').session(session).lean(),
    () => Payroll.find(payrollFilter).select('_id employeeName month year netSalary paidAt paymentMethod paymentReference').session(session).lean()
  ];
  const [rawPayments, rawRefunds, expenses, operatingExpenses, payrolls] = session
    ? await sources.reduce(async (prev, fn) => [...(await prev), await fn()], Promise.resolve([]))
    : await Promise.all(sources.map((fn) => fn()));

  const invoiceIds = [...new Set([...rawPayments, ...rawRefunds].map((item) => String(item.invoiceId)))];
  const invoiceQuery = {
    ...tenantFilter,
    _id: { $in: invoiceIds },
    ...(campusEntities ? { classroomId: { $in: campusEntities.classroomIds } } : {})
  };
  const invoices = invoiceIds.length
    ? await TuitionFee.find(invoiceQuery).select('_id studentName className period').session(session).lean()
    : [];
  const invoiceById = new Map(invoices.map((item) => [String(item._id), item]));

  // Bước 3: Chuẩn hóa dòng giao dịch, nhóm theo ngày và tạo chữ ký toàn vẹn sourceSignature
  const rows = mapCashflowRows({
    payments: campusEntities ? rawPayments.filter((item) => invoiceById.has(String(item.invoiceId))) : rawPayments,
    refunds: campusEntities ? rawRefunds.filter((item) => invoiceById.has(String(item.invoiceId))) : rawRefunds,
    expenses,
    operatingExpenses,
    payrolls,
    invoiceById
  });
  rows.sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt) || String(b.id).localeCompare(String(a.id)));

  const daily = new Map();
  for (const row of rows) {
    const day = getWorkDate(row.paidAt);
    if (!daily.has(day)) {
      daily.set(day, { workDate: day, ...buildEmptyTotals(), unknownAmount: 0, issues: 0, count: 0, sourceTokens: [] });
    }
    const totals = daily.get(day);
    totals.sourceTokens.push(`${row.source}:${row.id}:${row.amount}:${row.method}:${row.reference}`);
    const prefix = row.method === 'cash' ? 'cash' : row.method === 'bank_transfer' ? 'bank' : row.method === 'ewallet' ? 'wallet' : '';
    if (prefix) totals[`${prefix}${row.direction === 'in' ? 'In' : 'Out'}`] += toMoneyNumber(row.amount);
    else totals.unknownAmount += toMoneyNumber(row.amount);
    totals.count += 1;
    if (row.issue) totals.issues += 1;
  }

  for (const totals of daily.values()) {
    totals.sourceSignature = createHash('sha256').update(totals.sourceTokens.sort().join('|')).digest('hex');
    delete totals.sourceTokens;
  }

  const overall = { ...buildEmptyTotals(), unknownAmount: 0, issues: 0, count: 0 };
  for (const item of daily.values()) {
    for (const key of [...CASHFLOW_KEYS, 'unknownAmount', 'issues', 'count']) {
      overall[key] += item[key];
    }
  }

  return { rows, daily: [...daily.values()].sort((a, b) => b.workDate.localeCompare(a.workDate)), overall };
};

/**
 * Đánh giá trạng thái khớp số giữa bản đối soát đã lưu với sổ dòng tiền hiện tại.
 *
 * @param {Object | null} record - Bản ghi `DailyCashReconciliation`
 * @param {Object} todayBook - Tổng hợp sổ dòng tiền của ngày đó
 * @returns {string} Mã trạng thái thuộc `RECONCILIATION_STATUS`
 */
const statusOf = (record, todayBook) => {
  if (!record) return RECONCILIATION_STATUS.NOT_RECORDED;
  if (
    record.sourceSignature !== todayBook.sourceSignature ||
    CASHFLOW_KEYS.some((key) => toMoneyNumber(record.bookSnapshot?.[key]) !== toMoneyNumber(todayBook[key]))
  ) {
    return RECONCILIATION_STATUS.STALE;
  }
  if (todayBook.unknownAmount || todayBook.issues) return RECONCILIATION_STATUS.NEEDS_REVIEW;
  return CASHFLOW_KEYS.every((key) => toMoneyNumber(record.actual?.[key]) === toMoneyNumber(todayBook[key]))
    ? RECONCILIATION_STATUS.MATCHED
    : RECONCILIATION_STATUS.DIFFERENCE;
};

/**
 * Lấy dữ liệu sổ quỹ kèm trạng thái đối soát từng ngày trong khoảng `from..to` (dùng chung cho cả API & Xuất Excel).
 *
 * @param {{ from?: string, to?: string, context?: Object | null, session?: import('mongoose').ClientSession | null }} params
 * @returns {Promise<{ rows: Array<Object>, daily: Array<Object>, overall: Object, from: string, to: string }>}
 */
const getCashbookData = async ({ from, to, context = null, session = null }) => {
  const validFrom = String(from || getWorkDate());
  const validTo = String(to || validFrom);
  if (!isValidCashbookDateRange(validFrom, validTo)) {
    throw createValidationError('Chọn khoảng ngày hợp lệ, tối đa 31 ngày', 422);
  }

  const tenantFilter = resolveCashbookTenantFilter(context);
  const [{ rows, daily, overall }, records] = await Promise.all([
    loadEntries(validFrom, validTo, session, context),
    DailyCashReconciliation.find({ ...tenantFilter, workDate: { $gte: validFrom, $lte: validTo } }).session(session).lean()
  ]);

  const byDate = new Map(records.map((item) => [item.workDate, item]));
  const emptyHash = createHash('sha256').update('').digest('hex');
  const dates = [];
  for (let day = validFrom; day <= validTo; day = addWorkDays(day, 1)) {
    const book = daily.find((item) => item.workDate === day) || {
      workDate: day, ...buildEmptyTotals(), unknownAmount: 0, issues: 0, count: 0, sourceSignature: emptyHash
    };
    const record = byDate.get(day);
    dates.push({
      ...book,
      reconciliation: record
        ? {
            _id: record._id, actual: record.actual, bookSnapshot: record.bookSnapshot,
            evidenceReference: record.evidenceReference, note: record.note, revision: record.revision,
            recordedByName: record.recordedByName, updatedAt: record.updatedAt, history: record.history,
            status: statusOf(record, book)
          }
        : null
    });
  }

  return { rows, daily: dates.reverse(), overall, from: validFrom, to: validTo };
};

/**
 * Lưu hoặc cập nhật bản đối soát sổ quỹ ngày trong một giao dịch ACID có kiểm tra khóa kỳ kế toán.
 *
 * @param {{ reqContext: Object, payload: Object }} params
 * @returns {Promise<{ revision: number, status: string }>}
 */
const recordDailyReconciliation = async ({ reqContext, payload }) => {
  const tenantFilter = buildTenantFilter(reqContext, { throwOnInvalid: true });
  const resolvedTenant = resolveTenantContext(reqContext);
  const tenantId = resolvedTenant.isValid && resolvedTenant.isSaaS ? resolvedTenant.tenantId : null;
  const { workDate, actual, evidenceReference, note, changeReason, expectedRevision } = payload;

  return runStudentTransaction(async (session) => {
    const actor = await User.findOne({ _id: reqContext.user._id, status: 'active', ...tenantFilter }).session(session);
    if (!actor || !ALLOWED_RECONCILIATION_ROLES.includes(actor.role)) {
      throw createValidationError('Người dùng không có quyền đối soát sổ quỹ hoặc tài khoản đã bị khóa', 403);
    }

    await lockOpenPeriod(workDate.slice(0, 7), session, reqContext);
    const { daily } = await loadEntries(workDate, workDate, session, reqContext, { schoolWide: true });
    const book = daily[0] || {
      ...buildEmptyTotals(), unknownAmount: 0, issues: 0,
      sourceSignature: createHash('sha256').update('').digest('hex')
    };

    const bookSnapshot = Object.fromEntries(CASHFLOW_KEYS.map((key) => [key, book[key]]));
    const actorName = actor.profile?.fullName || actor.username;
    const historyEntry = {
      revision: expectedRevision + 1, actual, bookSnapshot, sourceSignature: book.sourceSignature,
      evidenceReference, note, changedBy: actor._id, changedByName: actorName, changedAt: new Date(), changeReason
    };

    let record;
    if (expectedRevision === 0) {
      [record] = await DailyCashReconciliation.create([{
        ...(tenantId ? { tenantId } : { tenantId: null }),
        workDate, actual, bookSnapshot, sourceSignature: book.sourceSignature, evidenceReference, note,
        revision: 1, recordedBy: actor._id, recordedByName: actorName, history: [historyEntry]
      }], { session });
    } else {
      record = await DailyCashReconciliation.findOneAndUpdate(
        { ...tenantFilter, workDate, revision: expectedRevision },
        {
          $set: {
            actual, bookSnapshot, sourceSignature: book.sourceSignature, evidenceReference, note,
            revision: expectedRevision + 1, recordedBy: actor._id, recordedByName: actorName
          },
          $push: { history: historyEntry }
        },
        { returnDocument: 'after', runValidators: true, session }
      );
      if (!record) {
        throw createValidationError('Bản đối soát đã thay đổi. Hãy tải lại trước khi sửa.', 409);
      }
    }

    return { revision: record.revision, status: statusOf(record, book) };
  });
};

module.exports = {
  loadEntries,
  statusOf,
  getCashbookData,
  recordDailyReconciliation
};
