'use strict';

/**
 * @fileoverview Sinh dữ liệu Tài chính – Học phí – Phiếu thu – Chi phí vận hành & Đối soát Sổ quỹ xuyên suốt 24 tháng
 * (`seedFinance2Years.js`). Toàn bộ hóa đơn và phiếu thu liên kết ObjectId trực tiếp trong bộ nhớ và ghi lô tốc độ cao.
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const mongoose = require('mongoose');
const FeeSchedule = require('../../models/zone4_finance/FeeSchedule');
const TuitionFee = require('../../models/zone4_finance/TuitionFee');
const Payment = require('../../models/zone4_finance/Payment');
const OperatingExpense = require('../../models/zone4_finance/OperatingExpense');
const OperatingExpenseRequest = require('../../models/zone4_finance/OperatingExpenseRequest');
const DailyCashReconciliation = require('../../models/zone4_finance/DailyCashReconciliation');
const { pad2, bulkInsertChunks } = require('./seedCatalogData');

async function seedSchoolFinance2Years({ spec, core, activeMonths }) {
  if (!spec.enabledModules.includes('finance')) {
    return { invoiceCount: 0, paymentCount: 0, expenseCount: 0 };
  }

  const { tenant, usersByKey, classMetas, enrolledEntries } = core;
  const accountant = usersByKey.accountant || usersByKey.admin;

  // Các trường trọng điểm sinh trọn vẹn 24 tháng hóa đơn; các trường vệ tinh sinh tối đa 12 tháng gần nhất để giữ tốc độ tối ưu
  const financeMonths = spec.isFlagship
    ? activeMonths
    : activeMonths.slice(-Math.min(10, activeMonths.length));

  const feeScheduleBatch = [];
  const invoiceBatch = [];
  const paymentBatch = [];
  const expenseBatch = [];
  let receiptSeq = 1;

  for (const mObj of financeMonths) {
    const isPastClosed = mObj.offset >= 2;
    const isLastMonth = mObj.offset === 1;

    for (const cm of classMetas) {
      feeScheduleBatch.push({
        tenantId: tenant._id,
        period: mObj.period,
        classroomId: cm.doc._id,
        classroomName: cm.doc.name,
        tuitionBase: cm.tpl.tuitionBase,
        mealFee: cm.tpl.mealFee,
        totalAmount: cm.tpl.tuitionBase + cm.tpl.mealFee,
        dueDate: mObj.dueDate,
        note: `Biểu phí bán trú chuẩn kỳ ${mObj.period} - Lớp ${cm.doc.name}`
      });
    }

    for (let sIdx = 0; sIdx < enrolledEntries.length; sIdx += 1) {
      const { doc: st, classMeta } = enrolledEntries[sIdx];
      const mealDeduction = (sIdx + mObj.month) % 9 === 0 ? 110000 : 0;
      const effectiveMeal = Math.max(0, classMeta.tpl.mealFee - mealDeduction);
      const totalAmount = classMeta.tpl.tuitionBase + effectiveMeal;

      let status = 'paid';
      let paidAmount = totalAmount;
      if (!isPastClosed) {
        if (isLastMonth) {
          if (sIdx % 18 === 17) {
            status = 'unpaid';
            paidAmount = 0;
          } else if (sIdx % 15 === 14) {
            status = 'partial';
            paidAmount = 2500000;
          }
        } else {
          // Tháng hiện tại (M0): ~68% đã đóng đủ, ~12% đóng một phần, ~20% chờ thanh toán
          if (sIdx % 5 === 4) {
            status = 'unpaid';
            paidAmount = 0;
          } else if (sIdx % 8 === 6) {
            status = 'partial';
            paidAmount = 2200000;
          }
        }
      }

      const invId = new mongoose.Types.ObjectId();
      invoiceBatch.push({
        _id: invId,
        tenantId: tenant._id,
        studentId: st._id,
        studentName: st.fullName,
        classroomId: st.classroomId,
        className: st.className,
        period: mObj.period,
        tuitionBase: classMeta.tpl.tuitionBase,
        mealFee: effectiveMeal,
        totalAmount,
        paidAmount,
        dueDate: mObj.dueDate,
        status,
        note: mealDeduction > 0
          ? `Học phí kỳ ${mObj.period} (đã trừ 2 ngày ăn nghỉ có phép)`
          : `Học phí & bán trú kỳ ${mObj.period}`,
        createdAt: new Date(`${mObj.ym}-02T08:30:00+07:00`)
      });

      if (paidAmount > 0) {
        const payDay = pad2(4 + (sIdx % 14));
        const paidAt = new Date(`${mObj.ym}-${payDay}T10:15:00+07:00`);
        const isBank = sIdx % 5 !== 0;
        const rNo = `PT-${spec.shortTag.toUpperCase()}-${mObj.ym.replace('-', '')}-${String(receiptSeq++).padStart(4, '0')}`;
        paymentBatch.push({
          tenantId: tenant._id,
          invoiceId: invId,
          paidAt,
          amount: paidAmount,
          method: isBank ? 'bank_transfer' : 'cash',
          txnRef: isBank ? `VCB${mObj.ym.replace('-', '')}${String(receiptSeq).padStart(5, '0')}` : undefined,
          receiptNumber: rNo,
          idempotencyKey: `SEED2Y-${rNo}`,
          note: `Thu học phí kỳ ${mObj.period} - ${st.fullName}`,
          recordedBy: accountant._id,
          auditTrail: [{ action: 'created', actorId: accountant._id, actorName: accountant.profile.fullName, occurredAt: paidAt }]
        });
      }
    }

    // Chi phí vận hành định kỳ hằng tháng (Điện nước, Thực phẩm bếp, Vật tư học phẩm)
    const ymCompact = mObj.ym.replace('-', '');
    expenseBatch.push(
      {
        tenantId: tenant._id,
        category: 'utilities',
        payee: 'Công ty Điện lực & Nước sạch Đô thị',
        description: `Thanh toán điện điều hòa lớp học, bếp công nghiệp & nước sạch kỳ ${mObj.period}`,
        amount: 11500000 + (mObj.month % 4) * 950000,
        paidAt: new Date(`${mObj.ym}-12T14:00:00+07:00`),
        method: 'bank_transfer',
        transactionRef: `UNC-DIEN-${spec.shortTag}-${mObj.ym}`,
        documentNumber: `PC-${spec.shortTag.toUpperCase()}-${ymCompact}-01`,
        approvalReference: `BGH-${mObj.ym}-01`,
        idempotencyKey: `SEED2Y-EXP-${spec.code}-${mObj.ym}-01`,
        recordedBy: accountant._id,
        recordedByName: accountant.profile.fullName
      },
      {
        tenantId: tenant._id,
        category: 'services',
        payee: 'Công ty Thực phẩm Hữu cơ GreenFarm Việt Nam',
        description: `Quyết toán thực phẩm tươi sống & sữa học đường bán trú kỳ ${mObj.period}`,
        amount: Math.round(enrolledEntries.length * 680000) + (mObj.month % 3) * 1200000,
        paidAt: new Date(`${mObj.ym}-22T15:30:00+07:00`),
        method: 'bank_transfer',
        transactionRef: `UNC-BEP-${spec.shortTag}-${mObj.ym}`,
        documentNumber: `PC-${spec.shortTag.toUpperCase()}-${ymCompact}-02`,
        approvalReference: `BGH-${mObj.ym}-02`,
        idempotencyKey: `SEED2Y-EXP-${spec.code}-${mObj.ym}-02`,
        recordedBy: accountant._id,
        recordedByName: accountant.profile.fullName
      }
    );
  }

  await bulkInsertChunks(FeeSchedule, feeScheduleBatch);
  const invoiceCount = await bulkInsertChunks(TuitionFee, invoiceBatch);
  const paymentCount = await bulkInsertChunks(Payment, paymentBatch);
  const expenseCount = await bulkInsertChunks(OperatingExpense, expenseBatch);

  if (spec.isFlagship) {
    const curYm = financeMonths.at(-1).ym;
    await OperatingExpenseRequest.insertMany([
      {
        tenantId: tenant._id,
        category: 'maintenance',
        payee: 'Trung tâm Kỹ thuật Điện lạnh & Lọc khí Học đường',
        description: 'Bảo dưỡng định kỳ hệ thống điều hòa hai chiều và máy lọc không khí toàn trường',
        amount: 6800000,
        status: 'pending',
        requestKey: `REQ2Y-MAINT-${spec.code}-${curYm}`,
        requestedBy: accountant._id,
        requestedByName: accountant.profile.fullName
      }
    ]).catch(() => {});

    const sampleSnap = { cashIn: 14800000, cashOut: 0, bankIn: 96400000, bankOut: 12450000, walletIn: 0, walletOut: 0 };
    await DailyCashReconciliation.create({
      tenantId: tenant._id,
      workDate: `${curYm}-10`,
      actual: sampleSnap,
      bookSnapshot: sampleSnap,
      sourceSignature: `SEED2Y-SIG-${spec.code}-${curYm}-10`,
      evidenceReference: `DS-SOQUY-${spec.shortTag.toUpperCase()}-${curYm}-10`,
      note: 'Đối soát khớp 100% tồn quỹ tiền mặt và sao kê ngân hàng',
      revision: 1,
      recordedBy: accountant._id,
      recordedByName: accountant.profile.fullName
    }).catch(() => {});
  }

  return { invoiceCount, paymentCount, expenseCount };
}

module.exports = { seedSchoolFinance2Years };
