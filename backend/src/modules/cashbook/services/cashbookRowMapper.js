'use strict';

/**
 * @fileoverview Tiện ích gom phạm vi phân hiệu và chuẩn hóa dòng giao dịch của Module Sổ quỹ (`cashbookRowMapper`).
 * Tách riêng khỏi `cashbook.service.js` để đảm bảo mỗi tệp dịch vụ luôn gọn dưới 250 dòng theo `AGENTS.md`.
 */

const Classroom = require('../../../models/zone3_school/Classroom');
const Employee = require('../../../models/zone2_hr/Employee');
const ProcurementRequest = require('../../../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../../../models/zone6_procurement/PurchaseOrder');
const User = require('../../../models/zone1_system/User');
const {
  recordMatchesCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus
} = require('../../../services/campusScopeService');

/**
 * Truy vấn song song danh sách ID lớp học, nhân sự, tài khoản và đơn PO thuộc một phân hiệu cụ thể.
 *
 * @param {Object} tenantFilter - Bộ lọc `{ tenantId }`
 * @param {Object} targetCampus - Thông tin phân hiệu cần lọc
 * @param {import('mongoose').ClientSession | null} [session=null] - Phiên giao dịch MongoDB
 * @returns {Promise<{ classroomIds: Array, employeeIds: Array, userIds: Array, purchaseOrderIds: Array }>}
 */
const resolveCampusUserAndEntityScope = async (tenantFilter, targetCampus, session = null) => {
  const campusCond = buildCampusMongoCondition(targetCampus);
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

/**
 * Ánh xạ 5 nguồn chứng từ gốc sang định dạng dòng sổ quỹ thống nhất và đánh dấu cảnh báo thiếu chứng từ.
 *
 * @param {Object} sources - Dữ liệu thô từ 5 nguồn thu/chi
 * @returns {Array<Object>} Danh sách dòng bút toán chuẩn hóa
 */
const mapCashflowRows = ({ payments, refunds, expenses, operatingExpenses, payrolls, invoiceById }) => [
  ...payments.map((item) => {
    const invoice = invoiceById.get(String(item.invoiceId));
    return {
      id: item._id,
      source: 'tuition',
      direction: 'in',
      paidAt: item.paidAt,
      amount: item.amount,
      method: item.method,
      reference: item.txnRef || '',
      documentNumber: item.receiptNumber || '',
      party: invoice ? `${invoice.studentName} · ${invoice.className}` : 'Hóa đơn không còn tồn tại',
      period: invoice?.period || '',
      issue: !invoice ? 'Thiếu hóa đơn nguồn' : item.method !== 'cash' && !item.txnRef ? 'Thiếu mã giao dịch' : ''
    };
  }),
  ...refunds.map((item) => {
    const invoice = invoiceById.get(String(item.invoiceId));
    return {
      id: item._id,
      source: 'tuition_refund',
      direction: 'out',
      paidAt: item.paidAt,
      amount: item.amount,
      method: item.method || 'unknown',
      reference: item.transactionRef || '',
      documentNumber: item.documentNumber || '',
      party: invoice ? `${invoice.studentName} · ${invoice.className}` : 'Hóa đơn không còn tồn tại',
      period: invoice?.period || '',
      issue: !invoice
        ? 'Thiếu hóa đơn nguồn'
        : !item.documentNumber
          ? 'Thiếu chứng từ hoàn tiền'
          : item.method === 'bank_transfer' && !item.transactionRef
            ? 'Thiếu mã giao dịch'
            : ''
    };
  }),
  ...expenses.map((item) => ({
    id: item._id,
    source: 'purchase',
    direction: 'out',
    paidAt: item.paidAt,
    amount: item.amount,
    method: item.method,
    reference: item.transactionRef || '',
    documentNumber: item.documentNumber,
    party: `${item.orderCode} · ${item.supplierName}`,
    issue: item.method === 'bank_transfer' && !item.transactionRef ? 'Thiếu mã giao dịch' : ''
  })),
  ...operatingExpenses.map((item) => ({
    id: item._id,
    source: 'operating',
    direction: 'out',
    paidAt: item.paidAt,
    amount: item.amount,
    method: item.method,
    reference: item.transactionRef || '',
    documentNumber: item.documentNumber,
    party: `${item.payee} · ${item.description}`,
    category: item.category,
    issue: !item.documentNumber || !item.approvalReference
      ? 'Thiếu chứng từ/căn cứ chi'
      : item.method === 'bank_transfer' && !item.transactionRef
        ? 'Thiếu mã giao dịch'
        : ''
  })),
  ...payrolls.map((item) => ({
    id: item._id,
    source: 'payroll',
    direction: 'out',
    paidAt: item.paidAt,
    amount: item.netSalary,
    method: item.paymentMethod || 'unknown',
    reference: item.paymentReference || '',
    documentNumber: item.paymentReference || '',
    party: `${item.employeeName} · lương ${item.month}/${item.year}`,
    issue: !item.paymentMethod || !item.paymentReference ? 'Phiếu lương cũ thiếu thông tin chi trả' : ''
  }))
];

module.exports = {
  resolveCampusUserAndEntityScope,
  mapCashflowRows
};
