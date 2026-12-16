'use strict';

/**
 * @fileoverview Sinh dữ liệu Điểm danh Học sinh, Đơn xin nghỉ, Sổ chăm sóc hằng ngày và điều phối Bếp ăn / Tài sản
 * (`seedAttendanceAndKitchen.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const StudentAttendance = require('../../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../../models/zone3_school/StudentLeaveRequest');
const ClassroomDailyCareReport = require('../../models/zone3_school/ClassroomDailyCareReport');
const { DEFAULT_SCHOOL_TIMEZONE, startOfWorkDate, addWorkDays } = require('../../utils/dateHelpers');
const { isWeekdayYmd, bulkInsertChunks } = require('./seedCatalogData');
const { seedKitchenAssetsAndNotices } = require('./seedKitchenAndAssets');

async function seedSchoolAttendanceAndKitchen({ spec, core, todayKey, activeMonths }) {
  const { tenant, classMetas, enrolledEntries } = core;

  // 1. Điểm danh Học sinh (mẫu các tháng lịch sử + liên tục các ngày gần đây + HÔM NAY để đẩy suất ăn lên Bếp)
  const attDaysSet = new Set([todayKey]);
  const recentLookback = spec.isFlagship ? 14 : 4;
  for (let b = recentLookback; b >= 1; b -= 1) {
    const ymd = addWorkDays(todayKey, -b);
    if (isWeekdayYmd(ymd)) attDaysSet.add(ymd);
  }
  if (spec.isFlagship) {
    for (const mObj of activeMonths.slice(0, -1)) {
      const sampleDay = mObj.weekdayKeys[2];
      if (sampleDay && sampleDay < todayKey) attDaysSet.add(sampleDay);
    }
  }

  const sortedDays = [...attDaysSet].sort();
  const stuAttBatch = [];
  const todayPresentByClass = new Map();

  for (let dIdx = 0; dIdx < sortedDays.length; dIdx += 1) {
    const dateKey = sortedDays[dIdx];
    const attendDate = startOfWorkDate(dateKey, DEFAULT_SCHOOL_TIMEZONE);
    const isToday = dateKey === todayKey;

    for (let sIdx = 0; sIdx < enrolledEntries.length; sIdx += 1) {
      const { doc: st, classMeta } = enrolledEntries[sIdx];
      const mod = (dIdx * 7 + sIdx * 13) % 24;
      let status = 'present';
      if (mod === 0) status = 'absent_permission';
      else if (mod === 1 && !isToday) status = 'absent';
      else if (mod === 2) status = 'late';

      const hasIn = status === 'present' || status === 'late';
      if (isToday && hasIn) {
        const cidStr = String(st.classroomId);
        todayPresentByClass.set(cidStr, (todayPresentByClass.get(cidStr) || 0) + 1);
      }

      stuAttBatch.push({
        tenantId: tenant._id,
        studentId: st._id,
        studentName: st.fullName,
        classroomId: st.classroomId,
        className: st.className,
        attendDate,
        attendanceDateKey: dateKey,
        status,
        checkInTime: hasIn ? new Date(`${dateKey}T${status === 'late' ? '08:18' : '07:38'}:00+07:00`) : undefined,
        checkOutTime: hasIn && !isToday ? new Date(`${dateKey}T16:40:00+07:00`) : undefined,
        attendanceMethod: sIdx % 3 === 0 ? 'face' : 'manual',
        recordedBy: classMeta.homeroom._id,
        recordedByName: classMeta.homeroom.profile.fullName,
        note: status === 'absent_permission' ? 'Gia đình xin nghỉ phép trên ứng dụng' : 'Sức khỏe ổn định'
      });
    }
  }
  const studentAttCount = await bulkInsertChunks(StudentAttendance, stuAttBatch);

  if (enrolledEntries.length > 0) {
    const first = enrolledEntries[0];
    await StudentLeaveRequest.create({
      tenantId: tenant._id,
      studentId: first.doc._id,
      studentName: first.doc.fullName,
      classroomId: first.doc.classroomId,
      className: first.doc.className,
      requesterId: first.parentUser._id,
      requesterName: first.parentUser.profile.fullName,
      startDate: addWorkDays(todayKey, 1),
      endDate: addWorkDays(todayKey, 1),
      reason: 'Gia đình xin phép cho bé đi khám sức khỏe định kỳ',
      status: 'pending'
    }).catch(() => {});
  }

  if (spec.enabledModules.includes('daily_care')) {
    const careDocs = classMetas.slice(0, Math.max(2, classMetas.length - 2)).map((cm) => ({
      tenantId: tenant._id,
      classroomId: cm.doc._id,
      className: cm.doc.name,
      reportDate: startOfWorkDate(todayKey),
      dateKey: todayKey,
      activities: 'Cả lớp tham gia thể dục sáng sôi nổi, thực hành kỹ năng tự phục vụ và góc nghệ thuật sáng tạo.',
      meals: 'Các con ăn hết suất, ngon miệng và uống sữa hạt buổi xế đầy đủ.',
      sleep: 'Ngủ trưa sâu giấc từ 11h30 – 14h00.',
      health: 'Sức khỏe cả lớp ổn định, rửa tay xà phòng sạch sẽ trước bữa ăn.',
      recordedBy: cm.homeroom._id,
      recordedByName: cm.homeroom.profile.fullName,
      sentAt: new Date(`${todayKey}T15:30:00+07:00`)
    }));
    await ClassroomDailyCareReport.insertMany(careDocs).catch(() => {});
  }

  await seedKitchenAssetsAndNotices({ spec, core, todayKey, todayPresentByClass });
  return { studentAttCount };
}

module.exports = { seedSchoolAttendanceAndKitchen };
