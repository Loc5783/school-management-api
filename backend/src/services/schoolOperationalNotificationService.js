'use strict';

/**
 * @fileoverview Dịch vụ Cảnh báo & Nhắc việc Vận hành Nội bộ theo Từng Trường (`tenantId`).
 *
 * Nguyên tắc cốt lõi (Chuẩn SaaS Multi-Tenant):
 * - Mọi cảnh báo vận hành hằng ngày của nhà trường (chưa điểm danh học sinh, mẫu lưu thức ăn bếp 24h,
 *   ý kiến phụ huynh chờ phản hồi, đơn xin nghỉ phép học sinh, sự kiện máy chấm công chưa ánh xạ)
 *   CHỈ thuộc về nội bộ trường đó (`tenantId`) — tuyệt đối KHÔNG đẩy lên SuperAdmin (đơn vị phân phối phần mềm)
 *   và tuyệt đối KHÔNG gửi chéo sang trường khác.
 * - Tự động đồng bộ vào Chuông Thông báo (`Notification`) của đúng nhân sự phụ trách trong trường đó
 *   thông qua khóa chống trùng `deduplicationKey` theo ngày.
 */

const mongoose = require('mongoose');
const Notification = require('../models/zone1_system/Notification');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const { getTeacherClassroomIds, hasSchoolWideReadAccessAsync } = require('./schoolDataAccessService');
const { ALL_ENABLED_MODULES, sanitizeEnabledModules } = require('./superAdminControlService');
const {
  CONTINUITY_STATUS,
  analyzeClassroomContinuity
} = require('../modules/teacher-continuity');

// Bộ đệm ngắn 45 giây theo từng user trong trường để không truy vấn lặp mỗi lần polling chuông 5 giây
const SYNC_THROTTLE_MS = 45 * 1000;
const lastSyncByUserMap = new Map();

const getVietnamTodayContext = () => {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 3600 * 1000);
  const yyyy = vnTime.getUTCFullYear();
  const mm = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnTime.getUTCDate()).padStart(2, '0');
  const todayKey = `${yyyy}-${mm}-${dd}`;
  const todayDisplay = `${dd}/${mm}/${yyyy}`;
  const startOfToday = new Date(`${todayKey}T00:00:00.000+07:00`);
  const endOfToday = new Date(`${todayKey}T23:59:59.999+07:00`);
  const dayOfWeek = vnTime.getUTCDay();
  return {
    todayKey,
    todayDisplay,
    startOfToday,
    endOfToday,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6
  };
};

/**
 * Tính danh sách cảnh báo vận hành trong ngày của riêng 1 trường (`tenantId`) theo đúng vai trò người dùng.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId | string | null} params.tenantId
 * @param {object} params.user
 * @param {object} [params.req]
 * @returns {Promise<Array<{ key: string, severity: string, title: string, message: string, link: string, type: string }>>}
 */
const collectSchoolOperationalAlerts = async ({ tenantId, user, req = null }) => {
  if (!user?._id || user.role === 'parent') {
    return [];
  }

  const hasValidTenant = tenantId && mongoose.Types.ObjectId.isValid(String(tenantId));
  const tenantObjectId = hasValidTenant ? new mongoose.Types.ObjectId(String(tenantId)) : null;
  const tenantFilter = tenantObjectId ? { tenantId: tenantObjectId } : { tenantId: { $in: [null, undefined] } };

  // Chỉ sinh cảnh báo và thông báo chuông cho các phân hệ / Add-on đang được cấp phép tại trường
  let enabledSet = new Set(ALL_ENABLED_MODULES);
  const resolvedTenant =
    req?.tenant ||
    (tenantObjectId ? await Tenant.findById(tenantObjectId).select('enabledModules config').lean() : null);
  if (resolvedTenant?.config?.moduleGateConfigured) {
    enabledSet = new Set(sanitizeEnabledModules(resolvedTenant.enabledModules));
  }
  const hasMod = (mk) => enabledSet.has(mk);

  const { todayKey, todayDisplay, startOfToday, endOfToday, isWeekend } = getVietnamTodayContext();
  const role = user.role;
  const isSchoolWideTeacher = role === 'teacher' && (await hasSchoolWideReadAccessAsync(user, req));
  const alerts = [];

  // 1. Nhắc điểm danh học sinh hôm nay (dành cho Ban Giám đốc / Hiệu trưởng, Tổng phụ trách & Giáo viên — KHÔNG gửi cho Admin kỹ thuật trường)
  if (hasMod('attendance') && !isWeekend && ['principal', 'teacher'].includes(role)) {
    let classScopeFilter = {};
    let skipAttendanceAlert = false;
    if (role === 'teacher' && !isSchoolWideTeacher) {
      const teacherClassIds = await getTeacherClassroomIds(user, req);
      if (!teacherClassIds.length) {
        skipAttendanceAlert = true;
      } else {
        classScopeFilter = { classroomId: { $in: teacherClassIds } };
      }
    }

    const [enrolledCount, recordedTodayCount] = skipAttendanceAlert
      ? [0, 0]
      : await Promise.all([
          Student.countDocuments({ ...tenantFilter, ...classScopeFilter, status: 'enrolled' }),
          StudentAttendance.countDocuments({
            ...tenantFilter,
            ...classScopeFilter,
            $or: [
              { attendanceDateKey: todayKey },
              { attendDate: { $gte: startOfToday, $lte: endOfToday } }
            ]
          })
        ]);

    if (!skipAttendanceAlert && enrolledCount > 0 && recordedTodayCount === 0) {
      alerts.push({
        key: `attendance-missing:${todayKey}`,
        severity: 'warning',
        type: 'attendance',
        title: role === 'teacher' && !isSchoolWideTeacher
          ? 'Lớp phụ trách chưa ghi nhận điểm danh hôm nay'
          : 'Nhà trường chưa ghi nhận điểm danh học sinh hôm nay',
        message: role === 'teacher' && !isSchoolWideTeacher
          ? `Lớp của bạn có ${enrolledCount} học sinh đang theo học nhưng chưa điểm danh ngày ${todayDisplay}.`
          : `Trường hiện có ${enrolledCount} học sinh đang theo học nhưng chưa phát sinh bản ghi điểm danh ngày ${todayDisplay}.`,
        link: role === 'principal' ? '/attendance/reports' : '/attendance'
      });
    } else if (!skipAttendanceAlert && enrolledCount > recordedTodayCount && recordedTodayCount > 0 && role === 'teacher' && !isSchoolWideTeacher) {
      const remaining = enrolledCount - recordedTodayCount;
      alerts.push({
        key: `attendance-partial:${todayKey}`,
        severity: 'info',
        type: 'attendance',
        title: `Còn ${remaining} học sinh trong lớp chưa điểm danh hôm nay`,
        message: `Đã điểm danh ${recordedTodayCount}/${enrolledCount} bé trong ngày ${todayDisplay}.`,
        link: '/attendance'
      });
    }
  }

  // 2. Nhắc đơn xin nghỉ phép của học sinh đang chờ duyệt (Ban Giám đốc / Hiệu trưởng, Tổng phụ trách & Giáo viên)
  if (hasMod('attendance') && ['principal', 'teacher'].includes(role)) {
    let leaveScope = {};
    if (role === 'teacher' && !isSchoolWideTeacher) {
      const teacherClassIds = await getTeacherClassroomIds(user, req);
      leaveScope = { classroomId: { $in: teacherClassIds } };
    }
    const pendingLeaves = await StudentLeaveRequest.countDocuments({
      ...tenantFilter,
      ...leaveScope,
      status: 'pending'
    });
    if (pendingLeaves > 0) {
      alerts.push({
        key: `student-leave-pending:${todayKey}`,
        severity: 'info',
        type: 'leave_request',
        title: `Có ${pendingLeaves} đơn xin nghỉ học của phụ huynh chờ xử lý`,
        message: 'Vui lòng kiểm tra và phản hồi đơn xin nghỉ phép để cập nhật chuyên cần & suất ăn bán trú.',
        link: '/attendance/leave-requests'
      });
    }
  }

  // 3. Cảnh báo mẫu lưu thức ăn 24h tại bếp của trường (Ban Giám đốc / Hiệu trưởng & Đầu bếp)
  if (hasMod('nutrition') && ['principal', 'chef'].includes(role)) {
    const alertSampleCount = await FoodSample.countDocuments({
      ...tenantFilter,
      status: { $in: ['sent_to_lab', 'investigating'] }
    });
    if (alertSampleCount > 0) {
      alerts.push({
        key: `food-sample-alert:${todayKey}`,
        severity: 'critical',
        type: 'nutrition',
        title: 'Cảnh báo mẫu lưu thức ăn bếp ăn bán trú',
        message: `Bếp ăn của trường đang có ${alertSampleCount} mẫu lưu ở trạng thái gửi xét nghiệm / kiểm tra ATTP.`,
        link: role === 'chef' ? '/kitchen' : '/nutrition'
      });
    }
  }

  // 4. Nhắc phản hồi phụ huynh gửi riêng cho trường (dành cho Ban Giám đốc / Hiệu trưởng)
  if (hasMod('feedback') && role === 'principal') {
    const openFeedbackCount = await ParentFeedback.countDocuments({
      ...tenantFilter,
      status: { $in: ['pending', 'in_progress'] }
    });
    if (openFeedbackCount > 0) {
      alerts.push({
        key: `parent-feedback-open:${todayKey}`,
        severity: 'info',
        type: 'info',
        title: `Có ${openFeedbackCount} ý kiến phụ huynh gửi nhà trường chờ phản hồi`,
        message: 'Kiểm tra mục Phản hồi phụ huynh để tiếp nhận và giải đáp kịp thời trong phạm vi nhà trường.',
        link: '/parent-feedback'
      });
    }
  }

  // 5. Nhắc tài khoản Phụ huynh chờ kích hoạt / gắn con (dành riêng cho Admin hệ thống của trường)
  if (hasMod('accounts') && role === 'admin') {
    const pendingParentsCount = await User.countDocuments({
      ...tenantFilter,
      role: 'parent',
      status: 'inactive'
    });
    if (pendingParentsCount > 0) {
      alerts.push({
        key: `parent-accounts-pending:${todayKey}`,
        severity: 'info',
        type: 'system',
        title: `Có ${pendingParentsCount} tài khoản Phụ huynh chờ liên kết & kích hoạt`,
        message: 'Mở mục Duyệt Tài khoản Phụ huynh để liên kết hồ sơ học sinh và kích hoạt quyền đăng nhập.',
        link: '/accounts?tab=parents'
      });
    }
  }

  // 6. Nhắc sự kiện máy chấm công của trường chưa ánh xạ hồ sơ (Admin hệ thống trường & HR)
  if (hasMod('timekeeping') && (role === 'admin' || (role === 'hr' && hasMod('hr')))) {
    const unmappedCount = await RawAttendanceEvent.countDocuments({
      ...tenantFilter,
      mappingStatus: 'UNMAPPED'
    });
    if (unmappedCount > 0) {
      alerts.push({
        key: `device-unmapped:${todayKey}`,
        severity: 'warning',
        type: 'system',
        title: `Có ${unmappedCount} lượt quẹt máy chấm công chưa gắn hồ sơ`,
        message: 'Mở quản lý Thiết bị chấm công của trường để ánh xạ ID máy với Học sinh hoặc Nhân viên.',
        link: role === 'admin' ? '/devices' : '/hr?tab=devices'
      });
    }
  }

  // 7. Cảnh báo Giáo viên nghỉ làm, lớp khuyết GV Chủ nhiệm, lớp trống GV hoặc dữ liệu phân công mồ côi
  // (Gửi cho HR, Tổng phụ trách / Tổ trưởng chuyên môn, Ban Giám hiệu và Giáo viên phụ cùng lớp)
  if (hasMod('classrooms') && !isWeekend && ['hr', 'principal', 'teacher'].includes(role)) {
    const isManagerOrSupervisor = ['hr', 'principal'].includes(role) || isSchoolWideTeacher;
    let restrictClassIds = null;
    if (!isManagerOrSupervisor) {
      restrictClassIds = await getTeacherClassroomIds(user, req);
    }

    if (isManagerOrSupervisor || (Array.isArray(restrictClassIds) && restrictClassIds.length > 0)) {
      const continuity = await analyzeClassroomContinuity({
        tenantFilter,
        dateKey: todayKey,
        restrictClassroomIds: restrictClassIds
      });

      if (isManagerOrSupervisor) {
        const criticalClasses = continuity.classrooms.filter(
          (c) => c.continuityStatus === CONTINUITY_STATUS.UNASSIGNED_CRITICAL
        );
        if (criticalClasses.length > 0) {
          const names = criticalClasses.slice(0, 4).map((c) => c.name).join(', ');
          alerts.push({
            key: `teacher-continuity-critical:${todayKey}`,
            severity: 'critical',
            type: 'warning',
            title: `Khẩn: Có ${criticalClasses.length} lớp có học sinh đang trống hoàn toàn giáo viên`,
            message: `Các lớp (${names}) chưa có giáo viên đứng lớp ngày ${todayDisplay}. HR & Tổng phụ trách cần bố trí giáo viên ngay.`,
            link: role === 'hr' ? '/hr?tab=staffing' : '/classrooms'
          });
        }

        const absentOrMissingHomeroom = continuity.classrooms.filter((c) =>
          [
            CONTINUITY_STATUS.HOMEROOM_ABSENT_TODAY,
            CONTINUITY_STATUS.SUPPORT_ABSENT_TODAY,
            CONTINUITY_STATUS.SHORTAGE_TODAY,
            CONTINUITY_STATUS.MISSING_HOMEROOM_COVERED
          ].includes(c.continuityStatus)
        );
        if (absentOrMissingHomeroom.length > 0) {
          const names = absentOrMissingHomeroom.slice(0, 4).map((c) => c.name).join(', ');
          alerts.push({
            key: `teacher-continuity-absent:${todayKey}`,
            severity: 'warning',
            type: 'warning',
            title: `Có ${absentOrMissingHomeroom.length} lớp có giáo viên nghỉ làm hoặc khuyết GV Chủ nhiệm`,
            message: `Lớp cần lưu ý (${names}) ngày ${todayDisplay}. Vui lòng kiểm tra giáo viên phụ tiếp quản hoặc phân người dạy thay.`,
            link: role === 'hr' ? '/hr?tab=staffing' : '/classrooms'
          });
        }
      } else {
        // Giáo viên phụ lớp / đồng phụ trách lớp: nhận cảnh báo khi đồng nghiệp cùng lớp nghỉ làm hôm nay hoặc lớp khuyết GVCN
        const myAffectedClasses = continuity.classrooms.filter((c) =>
          [
            CONTINUITY_STATUS.HOMEROOM_ABSENT_TODAY,
            CONTINUITY_STATUS.SUPPORT_ABSENT_TODAY,
            CONTINUITY_STATUS.SHORTAGE_TODAY,
            CONTINUITY_STATUS.MISSING_HOMEROOM_COVERED
          ].includes(c.continuityStatus)
        );
        if (myAffectedClasses.length > 0) {
          const detail = myAffectedClasses.map((c) => `${c.name}: ${c.statusHeadline}`).join('; ');
          alerts.push({
            key: `co-teacher-continuity:${todayKey}`,
            severity: 'warning',
            type: 'warning',
            title: 'Lớp bạn phụ trách có giáo viên nghỉ làm / khuyết GVCN hôm nay',
            message: `${detail}. Hệ thống đảm bảo đầy đủ quyền Điểm danh, Báo suất ăn Bếp, Đón trả & Sổ chăm sóc cho bạn.`,
            link: '/attendance'
          });
        }
      }
    }
  }

  return alerts;
};

/**
 * Đồng bộ không trùng lặp các cảnh báo vận hành trong ngày của trường vào Chuông Thông báo (`Notification`)
 * của đúng người dùng trong `tenantId` đó (không bao giờ gửi sang trường khác).
 *
 * @param {object} params
 * @param {any} params.tenantId
 * @param {object} params.user
 * @param {object} [params.req]
 * @param {boolean} [params.force]
 */
const syncSchoolOperationalNotifications = async ({ tenantId, user, req = null, force = false }) => {
  if (!user?._id || user.role === 'parent') return [];

  const cacheKey = `${tenantId || 'legacy'}:${user._id}`;
  const now = Date.now();
  if (!force && lastSyncByUserMap.has(cacheKey) && now - lastSyncByUserMap.get(cacheKey) < SYNC_THROTTLE_MS) {
    return [];
  }
  lastSyncByUserMap.set(cacheKey, now);

  const alerts = await collectSchoolOperationalAlerts({ tenantId, user, req });
  if (!alerts.length) return [];

  const hasValidTenant = tenantId && mongoose.Types.ObjectId.isValid(String(tenantId));
  const tenantObjectId = hasValidTenant ? new mongoose.Types.ObjectId(String(tenantId)) : null;

  await Promise.all(
    alerts.map(async (al) => {
      const deduplicationKey = `school-op:${tenantObjectId || 'legacy'}:${al.key}:${user._id}`;
      try {
        await Notification.updateOne(
          {
            deduplicationKey,
            ...(tenantObjectId ? { tenantId: tenantObjectId } : { tenantId: null })
          },
          {
            $setOnInsert: {
              ...(tenantObjectId ? { tenantId: tenantObjectId } : {}),
              recipientId: user._id,
              title: al.title,
              message: al.message,
              type: al.type || 'warning',
              link: al.link,
              deduplicationKey,
              metadata: {
                source: 'school_operational_reminder',
                severity: al.severity,
                priority: al.severity === 'critical' ? 'high' : 'normal'
              }
            }
          },
          { upsert: true }
        );
      } catch (err) {
        if (err?.code !== 11000) {
          console.error('[SchoolOperationalNotification] Lỗi tạo nhắc việc nội bộ trường:', err.message);
        }
      }
    })
  );

  return alerts;
};

module.exports = {
  collectSchoolOperationalAlerts,
  syncSchoolOperationalNotifications
};

