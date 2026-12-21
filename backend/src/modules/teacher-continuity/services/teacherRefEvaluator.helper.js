'use strict';

/**
 * @fileoverview Bộ đánh giá trạng thái tham chiếu Giáo viên đứng lớp & chẩn đoán mức độ thiếu hụt
 * cho từng Lớp học (`teacherRefEvaluator.helper.js`).
 */

const mongoose = require('mongoose');
const {
  SUPERVISOR_TEACHER_POSITIONS,
  CONTINUITY_STATUS,
  CONTINUITY_SEVERITY
} = require('../teacherContinuity.constants');

const isObjId = (val) => Boolean(val && mongoose.isValidObjectId(val));
const EXCLUDED_HOMEROOM_POSITIONS = new Set(['principal', 'vice_principal', 'admin', ...SUPERVISOR_TEACHER_POSITIONS]);

/**
 * Đánh giá một ID giáo viên trên lớp (`User._id` hoặc `Employee._id`) thuộc trạng thái:
 * `present` (đang đứng lớp), `absent` (nghỉ phép / tạm nghỉ / tạm ngưng TK), hay `orphan` (đã nghỉ việc / xóa / khóa TK).
 *
 * @param {Object} params
 * @returns {Object}
 */
const evaluateAssignedTeacherRef = ({
  rawId,
  embeddedName = '',
  roleInClass = 'support',
  userById,
  empByUserId,
  empById,
  leaveEmpIdSet
}) => {
  const idStr = rawId ? String(rawId) : '';
  if (!isObjId(idStr)) {
    return {
      refId: idStr,
      name: embeddedName || 'Tham chiếu lỗi',
      roleInClass,
      state: 'orphan',
      reason: 'invalid_id',
      employeeId: null,
      userId: null
    };
  }

  const userDoc = userById.get(idStr) || null;
  const empDoc = userDoc ? (empByUserId.get(idStr) || null) : (empById.get(idStr) || null);
  const linkedUserFromEmp = !userDoc && empDoc?.userId ? (userById.get(String(empDoc.userId)) || null) : null;
  const effectiveUser = userDoc || linkedUserFromEmp;

  if (!effectiveUser && !empDoc) {
    return {
      refId: idStr,
      name: embeddedName || 'Hồ sơ không còn tồn tại',
      roleInClass,
      state: 'orphan',
      reason: 'deleted_record',
      employeeId: null,
      userId: null
    };
  }

  const resolvedName =
    effectiveUser?.profile?.fullName || empDoc?.fullName || embeddedName || effectiveUser?.username || 'Giáo viên';

  if (empDoc?.status === 'resigned') {
    return {
      refId: idStr,
      name: resolvedName,
      roleInClass,
      state: 'orphan',
      reason: 'resigned',
      employeeId: String(empDoc._id),
      userId: effectiveUser ? String(effectiveUser._id) : null
    };
  }

  if (effectiveUser && (effectiveUser.status === 'inactive' || effectiveUser.role !== 'teacher')) {
    return {
      refId: idStr,
      name: resolvedName,
      roleInClass,
      state: 'orphan',
      reason: effectiveUser.status === 'inactive' ? 'account_revoked' : 'role_changed',
      employeeId: empDoc ? String(empDoc._id) : null,
      userId: String(effectiveUser._id)
    };
  }

  if (empDoc?.status === 'on_leave') {
    return {
      refId: idStr,
      name: resolvedName,
      roleInClass,
      state: 'absent',
      reason: 'on_leave',
      reasonLabel: 'Đang tạm nghỉ dài hạn',
      employeeId: String(empDoc._id),
      userId: effectiveUser ? String(effectiveUser._id) : null
    };
  }

  if (effectiveUser?.status === 'suspended') {
    return {
      refId: idStr,
      name: resolvedName,
      roleInClass,
      state: 'absent',
      reason: 'account_suspended',
      reasonLabel: 'Tài khoản đang tạm ngưng',
      employeeId: empDoc ? String(empDoc._id) : null,
      userId: String(effectiveUser._id)
    };
  }

  if (empDoc && leaveEmpIdSet.has(String(empDoc._id))) {
    return {
      refId: idStr,
      name: resolvedName,
      roleInClass,
      state: 'absent',
      reason: 'approved_leave',
      reasonLabel: 'Nghỉ phép đã duyệt hôm nay',
      employeeId: String(empDoc._id),
      userId: effectiveUser ? String(effectiveUser._id) : null
    };
  }

  const pos = String(empDoc?.position || effectiveUser?.employeeInfo?.position || '').trim().toLowerCase();
  return {
    refId: idStr,
    name: resolvedName,
    roleInClass,
    state: 'present',
    reason: '',
    reasonLabel: 'Đang đứng lớp',
    canPromoteToHomeroom: !EXCLUDED_HOMEROOM_POSITIONS.has(pos),
    canonicalTeacherId: effectiveUser ? String(effectiveUser._id) : String(empDoc._id),
    employeeId: empDoc ? String(empDoc._id) : null,
    userId: effectiveUser ? String(effectiveUser._id) : null
  };
};

/**
 * Kết luận trạng thái liên tục (`continuityStatus`), mức độ nghiêm trọng (`severity`) và hướng xử lý dự phòng
 * cho một lớp học từ danh sách giáo viên đã đánh giá.
 *
 * @param {Object} params
 * @returns {Object}
 */
const resolveClassroomContinuityVerdict = ({
  liveStudents,
  isSchoolDay,
  orphanRefs,
  validTeachers,
  presentTeachers,
  absentTeachers,
  activeSubstitutes,
  homeroomEval,
  supportPresent,
  promotableSupportTeachers,
  effectivePresentCount,
  missingCount
}) => {
  if (liveStudents <= 0) {
    return {
      continuityStatus: CONTINUITY_STATUS.UNASSIGNED_EMPTY,
      severity: orphanRefs.length > 0 ? CONTINUITY_SEVERITY.WARNING : CONTINUITY_SEVERITY.INFO,
      statusHeadline: 'Chưa có học sinh',
      fallbackGuidance: validTeachers.length > 0
        ? 'Lớp chưa có học sinh đang theo học (không tính vào mẫu số lớp vận hành).'
        : 'Phân công GV Chủ nhiệm trước khi xếp học sinh vào lớp.'
    };
  }

  if (validTeachers.length === 0 && activeSubstitutes.length === 0) {
    return {
      continuityStatus: CONTINUITY_STATUS.UNASSIGNED_CRITICAL,
      severity: CONTINUITY_SEVERITY.CRITICAL,
      statusHeadline: `Lớp có ${liveStudents} học sinh nhưng trống hoàn toàn giáo viên`,
      fallbackGuidance: 'Tổng phụ trách & Ban Giám hiệu tạm thời tiếp nhận điểm danh/đơn nghỉ; cần gán GV ngay.'
    };
  }

  if (!homeroomEval) {
    return {
      continuityStatus: CONTINUITY_STATUS.MISSING_HOMEROOM_COVERED,
      severity: CONTINUITY_SEVERITY.WARNING,
      statusHeadline: `Khuyết GV Chủ nhiệm — đang có ${supportPresent.length} GV phụ lớp tiếp quản`,
      fallbackGuidance: promotableSupportTeachers.length
        ? `Có thể đôn nhanh ${promotableSupportTeachers[0].name} lên làm GV Chủ nhiệm hoặc bổ nhiệm GV mới.`
        : 'GV phụ lớp đang duy trì Điểm danh, Sổ chăm sóc & Tin nhắn phụ huynh; cần bổ nhiệm GV Chủ nhiệm.'
    };
  }

  if (homeroomEval.state === 'absent' && isSchoolDay) {
    const coverNames = [
      ...supportPresent.map((s) => `${s.name} (GV phụ)`),
      ...activeSubstitutes.map((s) => `${s.name} (Dạy thay)`)
    ];
    return {
      continuityStatus: CONTINUITY_STATUS.HOMEROOM_ABSENT_TODAY,
      severity: effectivePresentCount === 0 ? CONTINUITY_SEVERITY.CRITICAL : CONTINUITY_SEVERITY.WARNING,
      statusHeadline: `GV Chủ nhiệm ${homeroomEval.name} nghỉ hôm nay (${homeroomEval.reasonLabel})`,
      fallbackGuidance: coverNames.length
        ? `Đang tiếp quản lớp: ${coverNames.join(', ')}.`
        : 'Lớp chưa có người đứng lớp thay thế hôm nay — HR & Tổng phụ trách cần bố trí người thay ngay!'
    };
  }

  if (absentTeachers.length > 0 && isSchoolDay) {
    return {
      continuityStatus: missingCount > 0 ? CONTINUITY_STATUS.SHORTAGE_TODAY : CONTINUITY_STATUS.SUPPORT_ABSENT_TODAY,
      severity: CONTINUITY_SEVERITY.WARNING,
      statusHeadline: `Có ${absentTeachers.length} GV phụ lớp nghỉ hôm nay (${absentTeachers.map((a) => a.name).join(', ')})`,
      fallbackGuidance: activeSubstitutes.length
        ? `Đã có ${activeSubstitutes.map((s) => s.name).join(', ')} hỗ trợ thay thế.`
        : `GV Chủ nhiệm ${homeroomEval.name} đang trực tiếp phụ trách lớp.`
    };
  }

  if (orphanRefs.length > 0) {
    return {
      continuityStatus: CONTINUITY_STATUS.ORPHAN_REFERENCE,
      severity: CONTINUITY_SEVERITY.WARNING,
      statusHeadline: `Còn ${orphanRefs.length} dữ liệu phân công cũ đã nghỉ việc/khóa TK cần làm sạch`,
      fallbackGuidance: 'Bấm “Đồng bộ & Làm sạch dữ liệu thiếu” để chuẩn hóa hồ sơ lớp.'
    };
  }

  return {
    continuityStatus: CONTINUITY_STATUS.HEALTHY,
    severity: CONTINUITY_SEVERITY.OK,
    statusHeadline: 'Đủ giáo viên đứng lớp',
    fallbackGuidance: ''
  };
};

module.exports = {
  evaluateAssignedTeacherRef,
  resolveClassroomContinuityVerdict
};
