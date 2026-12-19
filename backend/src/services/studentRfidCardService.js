'use strict';

/**
 * @fileoverview Dịch vụ Gán & Quản lý Thẻ từ Điểm danh / Đón trả (`attendanceCardId`) cho Học sinh mầm non.
 *
 * Nghiệp vụ đặc thù mầm non:
 * - Học sinh mầm non sử dụng Thẻ từ RFID / Mifare (`attendanceCardId`) để phụ huynh/giáo viên quẹt tại cổng
 *   hoặc đầu đọc thẻ trên máy Hikvision / Trạm Check-in (không thu thập khuôn mặt sinh trắc học của trẻ).
 * - Đảm bảo tính duy nhất của `attendanceCardId` trong phạm vi từng trường (`tenantId`) và tuân thủ phân quyền Phân hiệu (`campusId`).
 */

const mongoose = require('mongoose');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const { assertCampusWriteAccess } = require('./campusScopeService');

/**
 * Chuẩn hóa mã thẻ từ RFID (loại bỏ khoảng trắng thừa, ký tự điều khiển từ đầu đọc USB HID, in hoa thống nhất).
 *
 * @param {string} rawCardId - Chuỗi mã thẻ quẹt từ đầu đọc hoặc nhập tay.
 * @returns {string} Mã thẻ đã chuẩn hóa (tối đa 40 ký tự).
 */
function normalizeRfidCardCode(rawCardId) {
  return String(rawCardId || '')
    .replace(/[\u0000-\u001F\u007F\s]+/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Gán, đổi hoặc gỡ mã thẻ từ (`attendanceCardId`) cho 1 học sinh thuộc trường (`tenantId`).
 *
 * @param {Object} params - Ngữ cảnh thao tác.
 * @param {Object} params.req - Express request (phục vụ kiểm tra phạm vi phân hiệu `assertCampusWriteAccess`).
 * @param {import('mongoose').Types.ObjectId|string} params.tenantId - ID trường học từ JWT.
 * @param {string} params.studentId - ID hồ sơ học sinh.
 * @param {string} params.attendanceCardId - Mã thẻ từ mới (truyền chuỗi rỗng `''` nếu muốn gỡ thẻ cũ).
 * @returns {Promise<{ studentId: string, studentCode: string, fullName: string, className: string, attendanceCardId: string }>}
 */
async function assignStudentAttendanceCard({ req, tenantId, studentId, attendanceCardId }) {
  if (!tenantId) {
    const err = new Error('Thiếu ngữ cảnh trường học hợp lệ.');
    err.statusCode = 403;
    throw err;
  }
  if (!mongoose.isValidObjectId(studentId)) {
    const err = new Error('Mã hồ sơ học sinh không hợp lệ.');
    err.statusCode = 400;
    throw err;
  }

  const student = await Student.findOne({ _id: studentId, tenantId })
    .select('_id studentCode fullName classroomId className attendanceCardId status')
    .lean();

  if (!student) {
    const err = new Error('Không tìm thấy hồ sơ học sinh trong trường.');
    err.statusCode = 404;
    throw err;
  }

  if (student.classroomId && req) {
    const classroom = await Classroom.findOne({ _id: student.classroomId, tenantId })
      .select('campus campusCode')
      .lean();
    if (classroom) {
      assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
    }
  }

  const cleanCard = normalizeRfidCardCode(attendanceCardId);
  if (cleanCard.length > 40 || (cleanCard && !/^[A-Z0-9_:-]{2,40}$/.test(cleanCard))) {
    const err = new Error('Mã thẻ từ chỉ được chứa chữ cái, chữ số hoặc dấu gạch ngang (2–40 ký tự).');
    err.statusCode = 422;
    throw err;
  }

  if (cleanCard) {
    const duplicateStudent = await Student.findOne({
      tenantId,
      _id: { $ne: student._id },
      attendanceCardId: cleanCard
    })
      .select('_id fullName studentCode className')
      .lean();

    if (duplicateStudent) {
      const err = new Error(
        `Mã thẻ từ "${cleanCard}" hiện đang được gắn cho học sinh ${duplicateStudent.fullName} (${duplicateStudent.className || duplicateStudent.studentCode}). Vui lòng gỡ thẻ cũ hoặc dùng thẻ khác.`
      );
      err.code = 'DUPLICATE_STUDENT_CARD';
      err.statusCode = 409;
      throw err;
    }

    await Student.updateOne(
      { _id: student._id, tenantId },
      { $set: { attendanceCardId: cleanCard } }
    );
  } else {
    await Student.updateOne(
      { _id: student._id, tenantId },
      { $unset: { attendanceCardId: 1 } }
    );
  }

  return {
    studentId: String(student._id),
    studentCode: student.studentCode || '',
    fullName: student.fullName || '',
    className: student.className || '',
    attendanceCardId: cleanCard
  };
}

module.exports = {
  normalizeRfidCardCode,
  assignStudentAttendanceCard
};
