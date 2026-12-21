'use strict';

/**
 * @fileoverview Dịch vụ Kiểm soát An toàn Đón & Trả trẻ (`pickupSafetyGuardService.js`) — [P0-5].
 *
 * Thực thi 3 chốt chặn an toàn trẻ em bắt buộc ở tầng API:
 * 1. "Chờ đón" (`waitingCount`) CHỈ đếm trẻ đã có mặt sáng nay (`present` / `late`) và chưa ra về.
 * 2. Chặn tuyệt đối thao tác trả trẻ (`directHandover` & `confirmPickupRecord`) khi trẻ chưa được điểm danh sáng
 *    hoặc đang ghi nhận vắng mặt, trừ khi giáo viên ghi nhận bổ sung điểm danh kèm lý do rõ ràng (`>= 6` ký tự).
 * 3. Luồng "Nhập người đón khác" (người đón chưa nằm trong danh sách Bố/Mẹ/Ủy quyền đã duyệt) bắt buộc phải có:
 *    - Họ tên hợp lệ (`>= 2` ký tự)
 *    - Số điện thoại Việt Nam hợp lệ (`10` số di động hoặc `10–11` số cố định)
 *    - Xác nhận đã đối chiếu với Phụ huynh (`parentVerified === true` + hình thức + ghi chú xác thực)
 *    - Ghi vết bất biến vào `AuditLog` (`ADHOC_PICKER_HANDOVER_VERIFIED`).
 */

const AuditLog = require('../models/zone1_system/AuditLog');

const VALID_VERIFICATION_METHODS = Object.freeze([
  'phone_call',
  'message_confirm',
  'in_person',
  'otp'
]);

const VERIFICATION_METHOD_LABELS_VI = Object.freeze({
  phone_call: 'Gọi điện xác nhận trực tiếp với Phụ huynh',
  message_confirm: 'Phụ huynh nhắn tin / gửi xác nhận qua kênh liên lạc lớp',
  in_person: 'Phụ huynh đi cùng / bàn giao trực tiếp tại lớp',
  otp: 'Xác thực mã OTP Phụ huynh'
});

const fail = (message, status = 400, code = '') =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

/**
 * Chuẩn hóa & kiểm tra số điện thoại Việt Nam (hỗ trợ đầu `+84` / `84` quy về `0`).
 * @param {unknown} rawPhone
 * @returns {{ isValid: boolean, normalized: string }}
 */
const normalizeVietnamPhone = (rawPhone) => {
  const compact = String(rawPhone ?? '')
    .trim()
    .replace(/[\s.()-]/g, '');
  if (!compact) return { isValid: false, normalized: '' };

  let digits = compact;
  if (digits.startsWith('+84')) {
    digits = `0${digits.slice(3)}`;
  } else if (digits.startsWith('84') && (digits.length === 11 || digits.length === 12)) {
    digits = `0${digits.slice(2)}`;
  }

  const isValid = /^0([35789]\d{8}|2\d{8,9})$/.test(digits);
  return { isValid, normalized: isValid ? digits : compact };
};

/**
 * Tính bộ chỉ số tổng hợp danh sách đón trả của lớp:
 * `waitingCount` CHỈ đếm trẻ đã có mặt (`isPresentToday === true`) và chưa về (`!departed`).
 *
 * @param {Array<{ isPresentToday?: boolean, departed?: boolean, attendanceStatus?: string }>} roster
 */
const computePickupRosterSummary = (roster = []) => {
  let presentCount = 0;
  let departedCount = 0;
  let waitingCount = 0;
  let unmarkedCount = 0;

  for (const item of roster) {
    if (item?.isPresentToday) presentCount += 1;
    if (item?.departed) departedCount += 1;
    if (item?.isPresentToday && !item?.departed) waitingCount += 1;
    if (item?.attendanceStatus === 'unmarked' && !item?.departed) unmarkedCount += 1;
  }

  return {
    totalStudents: roster.length,
    presentCount,
    departedCount,
    waitingCount,
    unmarkedCount
  };
};

/**
 * Kiểm duyệt điều kiện điểm danh buổi sáng trước khi cho phép xác nhận trả trẻ.
 *
 * @param {{
 *   todayAttendance: { status?: string, checkInTime?: Date } | null,
 *   hasArrivalGateEvent?: boolean,
 *   supplementaryAttendance?: { confirmed?: boolean, reason?: string, checkInTime?: string, status?: string } | null
 * }} params
 */
const validateMorningAttendanceBeforePickup = ({
  todayAttendance,
  hasArrivalGateEvent = false,
  supplementaryAttendance = null
}) => {
  const currentStatus = todayAttendance?.status || 'unmarked';
  const hasValidMorningPresence =
    ['present', 'late'].includes(currentStatus) || Boolean(hasArrivalGateEvent);

  if (hasValidMorningPresence) {
    return {
      requiresSupplementaryWrite: false,
      previousStatus: currentStatus,
      reason: '',
      checkInClock: '',
      nextStatus: ['present', 'late'].includes(currentStatus) ? currentStatus : 'present'
    };
  }

  const confirmed = Boolean(supplementaryAttendance?.confirmed);
  const cleanReason = String(supplementaryAttendance?.reason || '').trim();

  if (!confirmed || cleanReason.length < 6) {
    const isAbsentMarked = ['absent', 'absent_permission', 'absent_no_permission'].includes(currentStatus);
    throw fail(
      isAbsentMarked
        ? 'Học sinh đang được ghi nhận Vắng mặt / Nghỉ phép hôm nay. Vui lòng bổ sung điểm danh có mặt kèm lý do (tối thiểu 6 ký tự) trước khi trả trẻ.'
        : 'Học sinh chưa được điểm danh sáng nay. Vui lòng bổ sung điểm danh có mặt kèm lý do (tối thiểu 6 ký tự) trước khi trả trẻ.',
      409,
      'MORNING_ATTENDANCE_REQUIRED'
    );
  }

  if (cleanReason.length > 300) {
    throw fail('Lý do bổ sung điểm danh tối đa 300 ký tự', 422);
  }

  const rawClock = String(supplementaryAttendance?.checkInTime || '07:45').trim();
  const checkInClock = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawClock) ? rawClock : '07:45';
  const nextStatus = supplementaryAttendance?.status === 'late' ? 'late' : 'present';

  return {
    requiresSupplementaryWrite: true,
    previousStatus: currentStatus,
    reason: cleanReason,
    checkInClock,
    nextStatus
  };
};

/**
 * Kiểm duyệt thông tin "Nhập người đón khác" (người đón phát sinh chưa đăng ký sẵn trong hồ sơ).
 *
 * @param {object} body
 * @param {{ _id?: any, profile?: { fullName?: string }, username?: string }} actorUser
 */
const validateAdHocPickerInput = (body = {}, actorUser = {}) => {
  const fullName = String(body.pickerFullName || '').trim();
  if (fullName.length < 2 || fullName.length > 120) {
    throw fail('Vui lòng nhập đầy đủ họ tên người đón khác (tối thiểu 2 ký tự).', 422);
  }

  const phoneCheck = normalizeVietnamPhone(body.pickerPhone);
  if (!phoneCheck.isValid) {
    throw fail(
      'Người đón khác bắt buộc phải có số điện thoại Việt Nam hợp lệ (10 chữ số, ví dụ 0912345678).',
      422
    );
  }

  const rawVerification = body.parentVerification && typeof body.parentVerification === 'object'
    ? body.parentVerification
    : {};
  const verified = body.parentVerified === true || rawVerification.verified === true;
  if (!verified) {
    throw fail(
      'Bắt buộc xác thực với Phụ huynh trước khi bàn giao trẻ cho người đón khác chưa đăng ký trong hồ sơ.',
      422
    );
  }

  const rawMethod = String(
    body.parentVerificationMethod || rawVerification.method || 'phone_call'
  ).trim();
  if (!VALID_VERIFICATION_METHODS.includes(rawMethod)) {
    throw fail('Hình thức xác thực với Phụ huynh không hợp lệ.', 422);
  }

  const verificationNote = String(
    body.parentVerificationNote ?? rawVerification.note ?? ''
  ).trim();
  if (verificationNote.length < 4 || verificationNote.length > 300) {
    throw fail(
      'Vui lòng ghi rõ nội dung đã xác thực với Phụ huynh (ví dụ: Đã gọi xác nhận với Mẹ bé lúc 16:20).',
      422
    );
  }

  const staffName = actorUser?.profile?.fullName || actorUser?.username || 'Nhân viên nhà trường';
  return {
    fullName,
    phone: phoneCheck.normalized,
    relationship: String(body.pickerRelationship || 'Người thân').trim() || 'Người thân',
    parentVerification: {
      verified: true,
      method: rawMethod,
      methodLabel: VERIFICATION_METHOD_LABELS_VI[rawMethod] || rawMethod,
      note: verificationNote,
      verifiedAt: new Date(),
      verifiedBy: actorUser?._id || null,
      verifiedByName: staffName
    }
  };
};

/**
 * Ghi nhật ký kiểm toán (`AuditLog`) cho thao tác bổ sung điểm danh khi đón trả & bàn giao người đón khác.
 */
const recordPickupSafetyAuditLogs = async ({
  tenantId,
  actorUser,
  student,
  pickupRecord,
  supplementaryCheck,
  adHocPickerData,
  sessionOpt
}) => {
  if (!actorUser?._id) return;
  const actorUsername = actorUser.username || actorUser.email || String(actorUser._id);
  const actorName = actorUser.profile?.fullName || actorUsername;
  const logs = [];

  if (supplementaryCheck?.requiresSupplementaryWrite) {
    logs.push({
      ...(tenantId ? { tenantId } : {}),
      actorId: actorUser._id,
      actorUsername,
      actorName,
      actorRole: actorUser.role || '',
      action: 'SUPPLEMENTARY_MORNING_CHECKIN_ON_PICKUP',
      targetType: 'Student',
      targetId: student._id,
      before: { attendanceStatus: supplementaryCheck.previousStatus },
      after: {
        studentCode: student.studentCode || '',
        studentName: student.fullName || '',
        attendanceStatus: supplementaryCheck.nextStatus,
        checkInClock: supplementaryCheck.checkInClock,
        pickupDate: pickupRecord?.pickupDate || ''
      },
      reason: supplementaryCheck.reason
    });
  }

  if (adHocPickerData?.parentVerification?.verified && pickupRecord?._id) {
    logs.push({
      ...(tenantId ? { tenantId } : {}),
      actorId: actorUser._id,
      actorUsername,
      actorName,
      actorRole: actorUser.role || '',
      action: 'ADHOC_PICKER_HANDOVER_VERIFIED',
      targetType: 'PickupRecord',
      targetId: pickupRecord._id,
      before: {},
      after: {
        studentId: String(student._id),
        studentCode: student.studentCode || '',
        studentName: student.fullName || '',
        className: pickupRecord.className || '',
        pickupDate: pickupRecord.pickupDate || '',
        pickerFullName: adHocPickerData.fullName,
        pickerPhone: adHocPickerData.phone,
        pickerRelationship: adHocPickerData.relationship,
        verificationMethod: adHocPickerData.parentVerification.method,
        verificationMethodLabel: adHocPickerData.parentVerification.methodLabel,
        verificationNote: adHocPickerData.parentVerification.note
      },
      reason: `${adHocPickerData.parentVerification.methodLabel}: ${adHocPickerData.parentVerification.note}`
    });
  }

  if (logs.length > 0) {
    await AuditLog.create(logs, sessionOpt);
  }
};

module.exports = {
  VALID_VERIFICATION_METHODS,
  VERIFICATION_METHOD_LABELS_VI,
  normalizeVietnamPhone,
  computePickupRosterSummary,
  validateMorningAttendanceBeforePickup,
  validateAdHocPickerInput,
  recordPickupSafetyAuditLogs
};
