'use strict';

/**
 * @fileoverview Vòng đời quyền truy cập tài khoản nội bộ: Tạm ngưng / Mở lại / Thu hồi / Khôi phục.
 *
 * Quy tắc nghiệp vụ:
 * - Tạm ngưng (`suspended`): khóa đăng nhập & thu hồi phiên ngay, GIỮ NGUYÊN phân công lớp, ca trực, máy chấm công
 *   (dùng khi nhân sự tạm vắng / đang xác minh). Mở lại là dùng tiếp như cũ.
 * - Thu hồi (`inactive`): khóa đăng nhập vĩnh viễn cho tới khi khôi phục; gỡ chủ nhiệm/phụ lớp, hủy ca trực tương lai,
 *   tắt ánh xạ máy chấm công. Hồ sơ nhân sự, lịch sử chấm công, lương được giữ nguyên.
 * - Khôi phục từ Thu hồi: mở đăng nhập lại; phân công lớp đã gỡ KHÔNG tự gắn lại (phải phân công lại).
 * - Không mở lại / khôi phục khi hồ sơ nhân sự đã "Nghỉ việc" (phải tái tuyển dụng trước).
 */

const Classroom = require('../models/zone3_school/Classroom');
const StaffShift = require('../models/zone2_hr/StaffShift');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const { getWorkDate } = require('../utils/dateHelpers');

const ACCESS_ACTIONS = Object.freeze({
  SUSPEND: 'suspend',
  RESUME: 'resume',
  RESTORE: 'restore'
});

const MIN_ACCESS_REASON_LENGTH = 5;
const MAX_ACCESS_REASON_LENGTH = 300;
const MAX_IMPACT_CLASS_NAMES = 20;

/**
 * Câu thông báo rõ ràng khi tài khoản bị chặn đăng nhập (thay cho câu chung chung "bị vô hiệu hóa").
 * @param {object} user
 * @returns {string}
 */
const buildAccountBlockedMessage = (user) => {
  const reason = user?.accessStatusInfo?.reason ? ` Lý do: ${user.accessStatusInfo.reason}.` : '';
  if (user?.role !== 'parent' && user?.status === 'inactive') {
    return `Tài khoản đã bị thu hồi quyền truy cập.${reason} Vui lòng liên hệ Quản trị nhà trường.`;
  }
  if (user?.status === 'suspended') {
    return `Tài khoản đang tạm ngưng.${reason} Vui lòng liên hệ Quản trị nhà trường để mở lại.`;
  }
  if (user?.accessEndsAt && new Date(user.accessEndsAt) <= new Date()) {
    return 'Tài khoản đã hết thời hạn truy cập. Vui lòng liên hệ Quản trị nhà trường.';
  }
  return 'Tài khoản đã bị vô hiệu hóa, bị khóa hoặc đã hết thời hạn truy cập';
};

/**
 * Bản tóm tắt lần đổi quyền truy cập gần nhất lưu trên User.
 * @param {'suspended'|'resumed'|'revoked'|'restored'} action
 * @param {string} reason
 * @param {object} actor - `req.user`
 */
const buildAccessStatusInfo = (action, reason, actor) => ({
  action,
  reason: String(reason || '').trim().slice(0, MAX_ACCESS_REASON_LENGTH),
  changedAt: new Date(),
  changedById: actor?._id || null,
  changedByName: actor?.profile?.fullName || actor?.username || ''
});

/**
 * Kiểm tra lý do thao tác (bắt buộc khi Tạm ngưng / Thu hồi).
 * @returns {string|null} Thông báo lỗi hoặc null nếu hợp lệ.
 */
const validateAccessReason = (reason) => {
  const clean = typeof reason === 'string' ? reason.trim() : '';
  if (clean.length < MIN_ACCESS_REASON_LENGTH || clean.length > MAX_ACCESS_REASON_LENGTH) {
    return `Vui lòng nhập lý do (${MIN_ACCESS_REASON_LENGTH}–${MAX_ACCESS_REASON_LENGTH} ký tự) để lưu nhật ký`;
  }
  return null;
};

/**
 * Thống kê những gì sẽ bị ảnh hưởng nếu Thu hồi tài khoản — hiển thị trong hộp thoại xác nhận.
 * Chạy song song 4 truy vấn đếm/đọc gọn (không N+1).
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {string|null} params.employeeId
 * @param {object} params.tenantFilter - Bộ lọc tenant đã xác thực.
 * @returns {Promise<{ homeroomClasses: string[], supportClasses: string[], futureShiftCount: number, activeDeviceMappingCount: number }>}
 */
const collectStaffRevokeImpact = async ({ userId, employeeId = null, tenantFilter }) => {
  const teacherIds = [userId, employeeId].filter(Boolean);
  const today = getWorkDate();
  const mappingOr = [{ userId }];
  if (employeeId) mappingOr.push({ subjectType: 'EMPLOYEE', subjectId: employeeId });

  const [homeroom, support, futureShiftCount, activeDeviceMappingCount] = await Promise.all([
    Classroom.find({ ...tenantFilter, status: 'active', homeroomTeacherId: { $in: teacherIds } })
      .select('name')
      .limit(MAX_IMPACT_CLASS_NAMES)
      .lean(),
    Classroom.find({ ...tenantFilter, status: 'active', 'teachers.teacherId': { $in: teacherIds }, homeroomTeacherId: { $nin: teacherIds } })
      .select('name')
      .limit(MAX_IMPACT_CLASS_NAMES)
      .lean(),
    employeeId
      ? StaffShift.countDocuments({ ...tenantFilter, employeeId, status: 'active', validUntil: { $gte: today } })
      : Promise.resolve(0),
    AttendanceDevicePersonMapping.countDocuments({ ...tenantFilter, active: true, $or: mappingOr })
  ]);

  return {
    homeroomClasses: homeroom.map((c) => c.name),
    supportClasses: support.map((c) => c.name),
    futureShiftCount,
    activeDeviceMappingCount
  };
};

module.exports = {
  ACCESS_ACTIONS,
  MIN_ACCESS_REASON_LENGTH,
  buildAccountBlockedMessage,
  buildAccessStatusInfo,
  validateAccessReason,
  collectStaffRevokeImpact
};

