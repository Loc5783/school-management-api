'use strict';

/**
 * Dịch vụ đồng bộ trạng thái học sinh qua cổng bảo vệ (Guard Gate) với Điểm danh lớp học / Thẻ từ RFID & Đón trả trẻ.
 *
 * Mục đích nghiệp vụ (`BUG-04`):
 * - Khi học sinh đã được quẹt thẻ từ RFID hoặc cô giáo điểm danh có mặt tại lớp (`StudentAttendance`),
 *   màn hình Bảo vệ (`/guard?tab=gate`) phải hiển thị ngay `"Đang ở trường"` kèm nút `"Kiểm tra người đón"`,
 *   thay vì vẫn hiện nút `"Ghi nhận vào trường"` gây trùng lặp thao tác.
 * - Khi học sinh đã được trả trẻ (`checkOutTime` hoặc `PickupRecord.status === 'confirmed'` hoặc `StudentGateEvent.direction === 'departure'`),
 *   hiển thị rõ `"Đã bàn giao rời trường"`.
 */

const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentGateEvent = require('../models/zone3_school/StudentGateEvent');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDateRange } = require('../utils/dateHelpers');

/**
 * Tổng hợp trạng thái cổng thống nhất trong ngày cho một danh sách học sinh bằng 1 đợt truy vấn song song O(1).
 *
 * @param {{
 *   tenantFilter: Record<string, any>,
 *   studentIds: Array<string | import('mongoose').Types.ObjectId>,
 *   dateKey: string
 * }} params
 * @returns {Promise<Map<string, {
 *   gateStatus: 'not_recorded' | 'arrival' | 'departure' | 'absent',
 *   gateStatusLabel: string,
 *   arrivedAt: Date | string | null,
 *   departedAt: Date | string | null,
 *   attendanceStatus: string | null
 * }>>}
 */
const resolveUnifiedStudentGateStatusMap = async ({ tenantFilter, studentIds, dateKey }) => {
  const resultMap = new Map();
  if (!Array.isArray(studentIds) || studentIds.length === 0 || !dateKey) {
    return resultMap;
  }

  const { start: dayStart, end: dayEnd } = getWorkDateRange(dateKey, DEFAULT_SCHOOL_TIMEZONE);

  // Bước 1: Tải song song điểm danh lớp/RFID, sự kiện cổng và phiếu bàn giao đã xác nhận
  const [attendances, gateEvents, confirmedPickups] = await Promise.all([
    StudentAttendance.find({
      ...tenantFilter,
      studentId: { $in: studentIds },
      $or: [
        { attendanceDateKey: dateKey },
        { attendDate: { $gte: dayStart, $lte: dayEnd } }
      ]
    })
      .select('studentId status checkInTime checkOutTime')
      .lean(),
    StudentGateEvent.find({
      ...tenantFilter,
      studentId: { $in: studentIds },
      gateDate: dateKey
    })
      .select('studentId direction occurredAt')
      .sort({ occurredAt: -1 })
      .lean(),
    PickupRecord.find({
      ...tenantFilter,
      studentId: { $in: studentIds },
      pickupDate: dateKey,
      status: 'confirmed'
    })
      .select('studentId confirmedAt')
      .sort({ confirmedAt: -1 })
      .lean()
  ]);

  const attByStudent = new Map(attendances.map((a) => [String(a.studentId), a]));
  const latestGateByStudent = new Map();
  for (const ev of gateEvents) {
    const key = String(ev.studentId);
    if (!latestGateByStudent.has(key)) {
      latestGateByStudent.set(key, ev);
    }
  }
  const pickupByStudent = new Map();
  for (const pk of confirmedPickups) {
    const key = String(pk.studentId);
    if (!pickupByStudent.has(key)) {
      pickupByStudent.set(key, pk);
    }
  }

  // Bước 2: Hợp nhất trạng thái theo thứ tự ưu tiên an toàn cổng trường
  for (const rawId of studentIds) {
    const sid = String(rawId);
    const att = attByStudent.get(sid) || null;
    const latestGate = latestGateByStudent.get(sid) || null;
    const pickup = pickupByStudent.get(sid) || null;

    const hasCheckedOut = Boolean(
      att?.checkOutTime || pickup || latestGate?.direction === 'departure'
    );
    const hasArrived = Boolean(
      ['present', 'late'].includes(att?.status) || latestGate?.direction === 'arrival'
    );
    const isAbsent = Boolean(['absent', 'absent_permission'].includes(att?.status));

    if (hasCheckedOut) {
      resultMap.set(sid, {
        gateStatus: 'departure',
        gateStatusLabel: 'Đã bàn giao rời trường',
        arrivedAt: att?.checkInTime || null,
        departedAt: att?.checkOutTime || pickup?.confirmedAt || latestGate?.occurredAt || null,
        attendanceStatus: att?.status || null
      });
    } else if (hasArrived) {
      resultMap.set(sid, {
        gateStatus: 'arrival',
        gateStatusLabel: 'Đang ở trường',
        arrivedAt: att?.checkInTime || latestGate?.occurredAt || null,
        departedAt: null,
        attendanceStatus: att?.status || 'present'
      });
    } else if (isAbsent) {
      resultMap.set(sid, {
        gateStatus: 'absent',
        gateStatusLabel:
          att.status === 'absent_permission' ? 'Nghỉ có phép hôm nay' : 'Vắng mặt hôm nay',
        arrivedAt: null,
        departedAt: null,
        attendanceStatus: att.status
      });
    } else {
      resultMap.set(sid, {
        gateStatus: 'not_recorded',
        gateStatusLabel: 'Chưa vào trường',
        arrivedAt: null,
        departedAt: null,
        attendanceStatus: null
      });
    }
  }

  return resultMap;
};

module.exports = {
  resolveUnifiedStudentGateStatusMap
};
