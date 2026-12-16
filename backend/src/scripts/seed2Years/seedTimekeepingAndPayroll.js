'use strict';

/**
 * @fileoverview Sinh dữ liệu 24 tháng (2 năm) Chấm công Nhân sự (`AttendanceRecord` gồm cả ngày 1.0 công,
 * nửa ngày 0.5 công, đi muộn & quên check-out), Ca trực (`StaffShift`), Nghỉ phép (`LeaveRequest`),
 * Máy chấm công + Nhật ký Webhook (`TimekeepingWebhookLog`) và Bảng tính lương 24 tháng (`Payroll`) (`seedTimekeepingAndPayroll.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const StaffShift = require('../../models/zone2_hr/StaffShift');
const AttendanceRecord = require('../../models/zone2_hr/AttendanceRecord');
const LeaveRequest = require('../../models/zone2_hr/LeaveRequest');
const Payroll = require('../../models/zone2_hr/Payroll');
const TimekeepingDevice = require('../../models/zone2_hr/TimekeepingDevice');
const TimekeepingWebhookLog = require('../../models/zone2_hr/TimekeepingWebhookLog');
const { DEFAULT_SCHOOL_TIMEZONE, startOfWorkDate, addWorkDays } = require('../../utils/dateHelpers');
const { pad2, bulkInsertChunks } = require('./seedCatalogData');

async function seedSchoolTimekeepingAndPayroll({ spec, core, todayKey, activeMonths }) {
  const { tenant, usersByKey, employeeDocs } = core;
  const now = new Date();

  // 1. Thiết bị Máy chấm công Khuôn mặt & Nhật ký đẩy Webhook (hiển thị số lượt đẩy sống động trên SuperAdmin)
  if (spec.enabledModules.includes('timekeeping')) {
    const dev = await TimekeepingDevice.create({
      tenantId: tenant._id,
      deviceCode: `HIK-${spec.code}-01`,
      name: `Máy chấm công Khuôn mặt Cổng chính (${spec.code})`,
      vendor: 'HIKVISION',
      model: 'DS-K1T341CMFW',
      host: '192.168.10.50',
      protocol: 'PUSH_API',
      enabled: true,
      status: 'ONLINE',
      lastHeartbeatAt: now,
      credentialKey: `HIK_${spec.shortTag.toUpperCase()}`,
      createdBy: usersByKey.admin._id
    });

    const logCount = spec.isFlagship ? 38 : 12;
    const webhookLogs = [];
    for (let l = 0; l < logCount; l += 1) {
      const emp = employeeDocs[l % employeeDocs.length];
      const receivedAt = new Date(now.getTime() - l * 3600000 * 4);
      webhookLogs.push({
        tenantId: tenant._id,
        schoolCode: spec.code,
        deviceId: dev._id,
        sourceIp: '192.168.10.50',
        personCode: emp.employeeCode,
        personName: emp.fullName,
        subjectType: 'EMPLOYEE',
        outcome: 'RECORDED',
        httpStatus: 200,
        message: `Ghi nhận quét khuôn mặt nhân sự ${emp.fullName}`,
        occurredAt: receivedAt,
        receivedAt,
        createdAt: receivedAt
      });
    }
    await TimekeepingWebhookLog.insertMany(webhookLogs, { ordered: false }).catch(() => {});
  }

  if (!spec.enabledModules.includes('hr') && !spec.enabledModules.includes('timekeeping')) {
    return { attendanceCount: 0, payrollCount: 0 };
  }

  // 2. Ca trực chuẩn cho toàn bộ nhân sự hưởng lương
  const firstFrom = activeMonths[0].firstDayYmd;
  const validUntil = `${activeMonths.at(-1).year + 1}-12-31`;
  const shiftDocs = employeeDocs
    .filter((emp) => ['chef', 'guard'].includes(emp.payrollRole))
    .map((emp) => ({
    tenantId: tenant._id,
    employeeId: emp._id,
    role: emp.payrollRole || 'teacher',
    name: emp.payrollRole === 'chef' ? 'Ca Bếp Bán trú (06:30 – 16:00)' : 'Ca Hành chính Mầm non (07:30 – 17:00)',
    startTime: emp.payrollRole === 'chef' ? '06:30' : '07:30',
    endTime: emp.payrollRole === 'chef' ? '16:00' : '17:00',
    weekdays: [1, 2, 3, 4, 5, 6],
    validFrom: firstFrom,
    validUntil,
    status: 'active',
    createdBy: usersByKey.admin._id
  }));
  await bulkInsertChunks(StaffShift, shiftDocs);

  // 3. Chấm công Nhân sự (`AttendanceRecord`):
  // - Các trường trọng điểm (`HANGHAI-NAM`, `HOANANG-A`): đầy đủ ngày làm việc 3 tháng gần nhất + mẫu các tháng cũ trong 24 tháng
  // - Các trường đối tác: đầy đủ tháng hiện tại & tháng trước để tra cứu `/timesheet` & `/my-timesheet` tức thì
  const targetAttMonths = spec.isFlagship ? activeMonths : activeMonths.slice(-2);
  const attBatch = [];

  for (const mObj of targetAttMonths) {
    const isRecentTwoMonths = mObj.offset <= 1;
    const candidateDays = isRecentTwoMonths
      ? mObj.workDayKeys.filter((d) => d <= todayKey)
      : mObj.weekdayKeys.filter((_, idx) => idx % 4 === 0 && _ <= todayKey);

    for (let dIdx = 0; dIdx < candidateDays.length; dIdx += 1) {
      const dateKey = candidateDays[dIdx];
      const workDate = startOfWorkDate(dateKey, DEFAULT_SCHOOL_TIMEZONE);
      const isToday = dateKey === todayKey;

      for (let eIdx = 0; eIdx < employeeDocs.length; eIdx += 1) {
        const emp = employeeDocs[eIdx];
        const mod = (dIdx * 11 + eIdx * 7 + mObj.month) % 29;
        // 1 ngày nghỉ phép không quẹt thẻ để khớp với LeaveRequest
        if (mod === 0 && !isToday) continue;

        const isHalfDayMorning = mod === 5 && !isToday;
        const isHalfDayAfternoon = mod === 12 && !isToday;
        const isMissingOut = !isToday && mObj.offset === 0 && mod === 18 && eIdx < 4;
        const isLate = mod === 3 || mod === 19;

        let checkInIso = `${dateKey}T${isLate ? '07:54' : '07:22'}:00+07:00`;
        let checkOutIso = `${dateKey}T17:06:00+07:00`;
        let workday = 1;
        let workingMinutes = 510;

        if (isHalfDayMorning) {
          checkInIso = `${dateKey}T07:25:00+07:00`;
          checkOutIso = `${dateKey}T12:00:00+07:00`;
          workday = 0.5;
          workingMinutes = 275;
        } else if (isHalfDayAfternoon) {
          checkInIso = `${dateKey}T13:00:00+07:00`;
          checkOutIso = `${dateKey}T17:05:00+07:00`;
          workday = 0.5;
          workingMinutes = 245;
        }

        const omitCheckout = isToday || isMissingOut;
        attBatch.push({
          tenantId: tenant._id,
          userId: emp.userId,
          employeeName: emp.fullName,
          workDate,
          checkInTime: new Date(checkInIso),
          checkOutTime: omitCheckout ? undefined : new Date(checkOutIso),
          workday: omitCheckout ? 0 : workday,
          status: omitCheckout ? 'incomplete' : 'present',
          source: 'merged',
          finalized: !omitCheckout,
          workingMinutes: omitCheckout ? 0 : workingMinutes,
          isLate: !isHalfDayAfternoon && isLate,
          lateMinutes: !isHalfDayAfternoon && isLate ? 24 : 0,
          scheduledStartTime: '07:30',
          checkInSource: 'biometric',
          checkOutSource: omitCheckout ? 'unknown' : 'biometric',
          calculatedBy: 'scheduled_job'
        });
      }
    }
  }
  const attendanceCount = await bulkInsertChunks(AttendanceRecord, attBatch);

  // Đơn xin nghỉ phép mẫu (1 đã duyệt hưởng lương trong tháng này + 1 chờ duyệt)
  if (employeeDocs.length >= 3) {
    const approvedDay = activeMonths.at(-1).weekdayKeys.find((d) => d < todayKey) || addWorkDays(todayKey, -2);
    const pendingDay = addWorkDays(todayKey, 2);
    await LeaveRequest.insertMany([
      {
        tenantId: tenant._id,
        employeeId: employeeDocs[1]._id,
        employeeCode: employeeDocs[1].employeeCode,
        employeeName: employeeDocs[1].fullName,
        departmentName: 'Tổ Chuyên môn',
        leaveType: 'annual',
        startDate: startOfWorkDate(approvedDay),
        endDate: startOfWorkDate(approvedDay),
        totalDays: 1,
        workDates: [approvedDay],
        requestedBy: employeeDocs[1].userId,
        approvedBy: usersByKey.principal._id,
        approvedAt: new Date(),
        reason: 'Nghỉ phép năm theo chế độ hợp đồng lao động',
        status: 'approved'
      },
      {
        tenantId: tenant._id,
        employeeId: employeeDocs[2]._id,
        employeeCode: employeeDocs[2].employeeCode,
        employeeName: employeeDocs[2].fullName,
        departmentName: 'Tổ Mẫu giáo',
        leaveType: 'personal',
        startDate: startOfWorkDate(pendingDay),
        endDate: startOfWorkDate(pendingDay),
        totalDays: 1,
        workDates: [pendingDay],
        requestedBy: employeeDocs[2].userId,
        reason: 'Xin nghỉ phép 1 ngày giải quyết việc gia đình, đã bàn giao giáo án lớp',
        status: 'pending'
      }
    ]).catch(() => {});
  }

  // 4. Bảng lương xuyên suốt 24 tháng (`Payroll` — do Kế toán lập & Hiệu trưởng duyệt)
  const payrollMonths = spec.isFlagship ? activeMonths : activeMonths.slice(-Math.min(12, activeMonths.length));
  const payrollBatch = [];
  for (const mObj of payrollMonths) {
    const isCurrentMonth = mObj.offset === 0;
    const stdDays = mObj.standardWorkDays || 26;
    const paidDate = new Date(`${mObj.ym}-28T15:00:00+07:00`);

    for (let eIdx = 0; eIdx < employeeDocs.length; eIdx += 1) {
      const emp = employeeDocs[eIdx];
      const base = emp.salaryConfig.baseSalary;
      const posAllow = emp.salaryConfig.positionAllowance;
      const lunchAllow = emp.salaryConfig.lunchAllowance;
      const actualDays = isCurrentMonth
        ? Math.max(10, Math.min(stdDays - 2, 22))
        : stdDays - ((eIdx + mObj.month) % 5 === 0 ? 0.5 : 0);
      const paidLeave = actualDays < stdDays && !isCurrentMonth ? 0.5 : 0;
      const insuranceDed = Math.round(base * 0.105);
      const proRatedBase = Math.round((base / stdDays) * Math.min(stdDays, actualDays + paidLeave));
      const grossSalary = proRatedBase + posAllow + lunchAllow;
      const netSalary = Math.max(0, grossSalary - insuranceDed);

      payrollBatch.push({
        tenantId: tenant._id,
        employeeId: emp._id,
        employeeCode: emp.employeeCode,
        employeeName: emp.fullName,
        departmentName: emp.departmentCode,
        position: emp.position,
        payrollRole: emp.payrollRole,
        month: mObj.month,
        year: mObj.year,
        baseSalary: base,
        standardWorkDays: stdDays,
        actualWorkDays: actualDays,
        paidLeaveDays: paidLeave,
        allowances: { position: posAllow, lunch: lunchAllow, other: 0 },
        deductions: { insurance: insuranceDed, advancePayment: 0, other: 0 },
        insuranceConfirmed: true,
        insuranceBasisNote: 'Trích BHXH 10.5% theo định mức hợp đồng Kế toán quản lý',
        grossSalary,
        netSalary,
        status: isCurrentMonth ? 'reviewed' : 'paid',
        reviewedBy: usersByKey.accountant._id,
        reviewedAt: isCurrentMonth ? now : paidDate,
        confirmedBy: isCurrentMonth ? undefined : usersByKey.principal._id,
        confirmedAt: isCurrentMonth ? undefined : paidDate,
        paidBy: isCurrentMonth ? undefined : usersByKey.accountant._id,
        paidAt: isCurrentMonth ? undefined : paidDate,
        paymentMethod: isCurrentMonth ? undefined : 'bank_transfer',
        paymentReference: isCurrentMonth ? '' : `UNC-${spec.shortTag.toUpperCase()}-${mObj.ym}-${pad2(eIdx + 1)}`,
        note: isCurrentMonth
          ? `Kế toán đã đối soát công tháng ${pad2(mObj.month)}/${mObj.year}, chờ Hiệu trưởng duyệt chi`
          : `Đã chuyển khoản lương tháng ${pad2(mObj.month)}/${mObj.year}`
      });
    }
  }
  const payrollCount = await bulkInsertChunks(Payroll, payrollBatch);
  return { attendanceCount, payrollCount };
}

module.exports = { seedSchoolTimekeepingAndPayroll };
