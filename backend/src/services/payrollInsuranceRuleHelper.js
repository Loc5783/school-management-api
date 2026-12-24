'use strict';

/**
 * Quy tắc tính trích đóng Bảo hiểm xã hội bắt buộc hàng tháng của Người lao động (`10.5%` — `BUG-15`).
 *
 * Căn cứ pháp lý (Luật Bảo hiểm xã hội Việt Nam):
 * - Người lao động không làm việc và không hưởng tiền lương từ `14 ngày làm việc` trở lên trong tháng
 *   thì không đóng bảo hiểm xã hội tháng đó (mặc định `0 đ` thay vì vẫn trừ cứng `10.5%` lương cơ bản).
 * - Nếu Kế toán đã xác nhận thủ công mức đóng BHXH trên phiếu nháp (`existing.insuranceConfirmed === true`),
 *   giữ nguyên số tiền và ghi chú Kế toán đã chốt.
 */

const EMPLOYEE_MANDATORY_INSURANCE_RATE = 0.105;
const UNPAID_DAYS_EXEMPT_THRESHOLD = 14;

/**
 * Tính khoản khấu trừ BHXH bắt buộc (`10.5%`) và ghi chú căn cứ trích đóng trên phiếu lương tháng.
 *
 * @param {{
 *   baseSalary: number,
 *   standardWorkDays: number,
 *   actualWorkDays: number,
 *   paidLeaveDays: number,
 *   existingPayroll?: { insuranceConfirmed?: boolean, insuranceBasisNote?: string, deductions?: { insurance?: number } } | null
 * }} params
 * @returns {{
 *   insuranceDeduction: number,
 *   insuranceBasisNote: string,
 *   isExemptByUnpaidDays: boolean,
 *   unworkedUnpaidDays: number
 * }}
 */
const resolveMonthlyEmployeeInsuranceDeduction = ({
  baseSalary,
  standardWorkDays = 26,
  actualWorkDays = 0,
  paidLeaveDays = 0,
  existingPayroll = null
}) => {
  const safeBase = Math.max(0, Number(baseSalary) || 0);
  const safeStandard = Math.max(1, Number(standardWorkDays) || 26);
  const paidDays = Math.min(
    safeStandard,
    Math.max(0, Number(actualWorkDays) || 0) + Math.max(0, Number(paidLeaveDays) || 0)
  );
  const unworkedUnpaidDays = Math.round(Math.max(0, safeStandard - paidDays) * 100) / 100;

  if (existingPayroll?.insuranceConfirmed) {
    return {
      insuranceDeduction: Math.max(0, Number(existingPayroll.deductions?.insurance) || 0),
      insuranceBasisNote:
        existingPayroll.insuranceBasisNote || 'Đã xác nhận mức trích BHXH theo đối soát Kế toán',
      isExemptByUnpaidDays: false,
      unworkedUnpaidDays
    };
  }

  if (unworkedUnpaidDays >= UNPAID_DAYS_EXEMPT_THRESHOLD) {
    return {
      insuranceDeduction: 0,
      insuranceBasisNote: `Miễn trích BHXH tháng (${unworkedUnpaidDays}/${safeStandard} công không hưởng lương >= 14 ngày)`,
      isExemptByUnpaidDays: true,
      unworkedUnpaidDays
    };
  }

  return {
    insuranceDeduction: Math.round(safeBase * EMPLOYEE_MANDATORY_INSURANCE_RATE),
    insuranceBasisNote: existingPayroll?.insuranceBasisNote || 'Trích BHXH bắt buộc 10.5% theo hợp đồng',
    isExemptByUnpaidDays: false,
    unworkedUnpaidDays
  };
};

module.exports = {
  EMPLOYEE_MANDATORY_INSURANCE_RATE,
  UNPAID_DAYS_EXEMPT_THRESHOLD,
  resolveMonthlyEmployeeInsuranceDeduction
};
