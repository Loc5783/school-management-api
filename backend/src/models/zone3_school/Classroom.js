const mongoose = require('mongoose');

const ClassroomSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    fullName: {
        type: String,
        trim: true
    },
    // Lớp mầm non có thể chưa tách môn học. Giữ tùy chọn này cho chương trình
    // đặc thù (ví dụ: tiếng Anh, năng khiếu) khi nhà trường cần khai báo.
    subject: {
        type: String,
        trim: true,
        maxlength: 120,
        default: ''
    },
    // Phân hiệu / Cơ sở trực thuộc trong trường (mặc định 'Cơ sở chính' để tương thích ngược)
    campus: {
        type: String,
        trim: true,
        maxlength: 120,
        default: 'Cơ sở chính'
    },
    campusCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 40,
        default: 'CS-CHINH'
    },
    // Hỗ trợ đầy đủ khối Nhà trẻ (từ 6 tháng tuổi) và khối Mẫu giáo (3–6 tuổi)
    ageGroup: {
        type: String,
        enum: ['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6'],
        required: true
    },
    maxSize: {
        type: Number,
        default: 25
    },
    requiredTeachers: { type: Number, min: 1, max: 25, default: 1 },
    teachingWeekdays: { type: [{ type: Number, min: 0, max: 6 }], default: [1, 2, 3, 4, 5] },
    schoolYear: {
        type: String,
        default: '2025-2026'
    },
    status: {
        type: String,
        enum: ['active', 'archived'],
        default: 'active'
    },
    // Nhúng danh sách giáo viên (theo thiết kế)
    teachers: [{
        teacherId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        teacherName: String,
        role: {
            type: String,
            enum: ['homeroom', 'support', 'subject'],
            default: 'support'
        },
        assignedAt: {
            type: Date,
            default: Date.now
        }
    }],
    // Nguồn phân quyền chính cho giáo viên chủ nhiệm. Giữ riêng với mảng
    // teachers để MongoDB có thể bảo đảm một giáo viên chỉ chủ nhiệm một lớp
    // trong cùng năm học đang hoạt động.
    homeroomTeacherId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    // Thống kê nhanh (tính toán định kỳ)
    statistics: {
        currentStudents: {
            type: Number,
            default: 0
        },
        male: {
            type: Number,
            default: 0
        },
        female: {
            type: Number,
            default: 0
        }
    }
}, {
    timestamps: true
});

// Index để tìm kiếm nhanh chuẩn Multi-Tenant
ClassroomSchema.index({ tenantId: 1, campus: 1, status: 1 });
ClassroomSchema.index({ tenantId: 1, schoolYear: 1, status: 1 });
ClassroomSchema.index({ name: 1 });
ClassroomSchema.index({ schoolYear: 1 });
ClassroomSchema.index({ status: 1 });
ClassroomSchema.index(
    { tenantId: 1, schoolYear: 1, homeroomTeacherId: 1 },
    {
        name: 'tenantId_1_schoolYear_1_homeroomTeacherId_1_unique',
        unique: true,
        partialFilterExpression: { status: 'active', homeroomTeacherId: { $type: 'objectId' }, tenantId: { $type: 'objectId' } }
    }
);
ClassroomSchema.index(
    { schoolYear: 1, homeroomTeacherId: 1 },
    {
        name: 'legacy_schoolYear_1_homeroomTeacherId_1_unique',
        unique: true,
        partialFilterExpression: { status: 'active', homeroomTeacherId: { $type: 'objectId' }, tenantId: null }
    }
);

module.exports = mongoose.model('Classroom', ClassroomSchema);
