'use strict';

/**
 * @fileoverview Bộ sinh nội dung thông báo Tiếng Việt theo từng nhóm vai trò nhận cảnh báo
 * khi Giáo viên nghỉ làm (`teacherAbsenceCopy.helper.js`).
 */

const { TEACHER_ABSENCE_EVENTS } = require('../teacherContinuity.constants');

/**
 * Định dạng chuỗi ngày `YYYY-MM-DD` sang `DD/MM/YYYY`.
 *
 * @param {string} ymd
 * @returns {string}
 */
const formatYmdVi = (ymd) => {
  const clean = String(ymd || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean.split('-').reverse().join('/') : clean;
};

const EVENT_VERB_MAP = Object.freeze({
  [TEACHER_ABSENCE_EVENTS.LEAVE_REQUESTED]: 'xin nghỉ phép',
  [TEACHER_ABSENCE_EVENTS.LEAVE_APPROVED]: 'đã được duyệt nghỉ phép',
  [TEACHER_ABSENCE_EVENTS.ON_LEAVE]: 'chuyển sang Tạm nghỉ dài hạn',
  [TEACHER_ABSENCE_EVENTS.RESIGNED]: 'đã nghỉ việc (đã gỡ khỏi lớp)',
  [TEACHER_ABSENCE_EVENTS.ROLE_TRANSFERRED]: 'điều chuyển công tác / rời vị trí đứng lớp',
  [TEACHER_ABSENCE_EVENTS.ACCOUNT_SUSPENDED]: 'bị tạm ngưng tài khoản công tác',
  [TEACHER_ABSENCE_EVENTS.ACCOUNT_REVOKED]: 'bị thu hồi tài khoản (đã gỡ khỏi lớp)',
  [TEACHER_ABSENCE_EVENTS.HANDOVER_SCHEDULED]: 'đã lên lịch bàn giao nghỉ việc',
  [TEACHER_ABSENCE_EVENTS.HANDOVER_COMPLETED]: 'đã hoàn tất bàn giao nghỉ việc',
  [TEACHER_ABSENCE_EVENTS.REPLACEMENT_ASSIGNED]: 'được bố trí giáo viên dạy thay'
});

/**
 * Xây dựng bộ tiêu đề và nội dung cảnh báo riêng cho HR, Tổng phụ trách/BGH và Giáo viên phụ cùng lớp.
 *
 * @param {Object} params
 * @returns {{ hrTitle: string, hrMessage: string, supervisorTitle: string, supervisorMessage: string, coTeacherTitle: string, coTeacherMessage: string }}
 */
const buildAlertCopy = ({
  eventType,
  teacherName,
  classSummaryText,
  coTeacherClassText,
  dateRangeText,
  reasonText,
  replacementTeacherName,
  hasUncoveredClasses
}) => {
  const safeTeacher = teacherName || 'Giáo viên';
  const dateSuffix = dateRangeText ? ` (${dateRangeText})` : '';
  const reasonSuffix = reasonText ? ` Lý do: ${reasonText}.` : '';
  const actionVerb = EVENT_VERB_MAP[eventType] || 'nghỉ làm';

  if (eventType === TEACHER_ABSENCE_EVENTS.REPLACEMENT_ASSIGNED) {
    return {
      hrTitle: `Đã bố trí dạy thay: ${classSummaryText}`,
      hrMessage: `Đã phân công ${replacementTeacherName || 'giáo viên thay thế'} đứng lớp thay ${safeTeacher}${dateSuffix}.`,
      supervisorTitle: `Cập nhật dạy thay lớp: ${classSummaryText}`,
      supervisorMessage: `${replacementTeacherName || 'Giáo viên dạy thay'} sẽ hỗ trợ đứng lớp thay ${safeTeacher}${dateSuffix}.`,
      coTeacherTitle: `Lớp có giáo viên dạy thay hỗ trợ${dateSuffix}`,
      coTeacherMessage: `${coTeacherClassText}: ${replacementTeacherName || 'Giáo viên dạy thay'} sẽ phối hợp cùng bạn trong thời gian ${safeTeacher} nghỉ.`
    };
  }

  const urgentPrefix = hasUncoveredClasses ? '[Cần bố trí GV] ' : '';
  return {
    hrTitle: `${urgentPrefix}Giáo viên nghỉ làm — ${classSummaryText}`,
    hrMessage: `${safeTeacher} ${actionVerb}${dateSuffix} tại ${classSummaryText}.${reasonSuffix} Vui lòng kiểm tra định mức và phân công giáo viên dạy thay / bổ sung.`,
    supervisorTitle: `${urgentPrefix}Cảnh báo lớp có GV nghỉ — ${classSummaryText}`,
    supervisorMessage: `${safeTeacher} ${actionVerb}${dateSuffix} tại ${classSummaryText}.${reasonSuffix} Tổng phụ trách & Ban Giám hiệu lưu ý điều phối chuyên môn, điểm danh và đón trả trẻ.`,
    coTeacherTitle: `Phối hợp đứng lớp khi đồng nghiệp nghỉ${dateSuffix}`,
    coTeacherMessage: `${coTeacherClassText}: Đồng nghiệp ${safeTeacher} ${actionVerb}${dateSuffix}. Bạn được mở đầy đủ quyền Điểm danh, Báo suất ăn Bếp, Đón trả & Sổ chăm sóc để lớp vận hành không gián đoạn.`
  };
};

module.exports = {
  formatYmdVi,
  buildAlertCopy
};
