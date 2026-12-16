const mongoose = require('mongoose');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDate, startOfWorkDate } = require('../../utils/dateHelpers');

const StudentAttendanceSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    studentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Student',
        required: true
    },
    studentName: {
        type: String,
        required: true
    },
    classroomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Classroom',
        required: true
    },
    className: {
        type: String,
        required: true
    },
    attendDate: {
        type: Date,
        required: true,
        default: () => startOfWorkDate(getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE), DEFAULT_SCHOOL_TIMEZONE)
    },
    // Ngày học theo timezone của trường, dùng để chống tạo trùng một học sinh/ngày.
    // Không bắt buộc ở schema để dữ liệu lịch sử chưa migrate vẫn đọc được.
    attendanceDateKey: {
        type: String,
        trim: true,
        match: /^\d{4}-\d{2}-\d{2}$/
    },
    status: {
        type: String,
        enum: ['present', 'absent', 'late', 'absent_permission'],
        default: 'present'
    },
    checkInTime: Date,
    checkOutTime: Date,
    attendanceMethod: {
        type: String,
        enum: ['manual', 'card', 'face', 'qr'],
        default: 'manual'
    },
    pickerName: String,
    recordedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    recordedByName: {
        type: String,
        required: true,
        default: 'Hệ thống'
    },
    // Đánh dấu trẻ đón về sớm trước giờ chia ăn xế chiều (13:30) để giảm suất xế cho Bếp mà không sai lệch khấu trừ ngày phép
    skipAfternoonSnack: {
        type: Boolean,
        default: false
    },
    note: String
}, {
    timestamps: true
});

// Indexes để truy vấn nhanh
StudentAttendanceSchema.index({ studentId: 1, attendDate: 1 });
StudentAttendanceSchema.index(
    { studentId: 1, attendanceDateKey: 1 },
    { unique: true, partialFilterExpression: { attendanceDateKey: { $exists: true } } }
);
StudentAttendanceSchema.index({ classroomId: 1, attendDate: 1 });
StudentAttendanceSchema.index({ attendDate: 1 });

// Indexes hỗ trợ multi-tenant (SaaS 1C)
StudentAttendanceSchema.index({ tenantId: 1, studentId: 1, attendDate: 1 });
StudentAttendanceSchema.index({ tenantId: 1, classroomId: 1, attendDate: 1 });
StudentAttendanceSchema.index({ tenantId: 1, attendDate: 1 });

module.exports = mongoose.model('StudentAttendance', StudentAttendanceSchema);
