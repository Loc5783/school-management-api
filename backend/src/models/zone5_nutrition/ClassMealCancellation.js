'use strict';

/**
 * @fileoverview Chứng từ Cô giáo chủ nhiệm (hoặc BGH) Báo cắt suất ăn trước 1 ngày cho lớp
 * phục vụ các buổi Liên hoan lớp, Sinh nhật tháng, Dã ngoại ngoại khóa...
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * - Gửi trước 16:00 (GMT+7) ngày hôm trước (`targetDateKey - 1`): Tự động có hiệu lực (`status = 'approved'`).
 * - Gửi sau 16:00 ngày hôm trước (đột xuất): Chuyển sang `status = 'pending_approval'`, chờ BGH hoặc Bếp trưởng duyệt ngoại lệ.
 * - Hỗ trợ cắt linh hoạt theo bữa (`breakfast`, `morningSnack`, `lunch`, `afternoonSnack`) và phạm vi (`entire_class` hoặc `selected_students`).
 * - Hỗ trợ 2 chế độ đối soát tài chính với Kế toán:
 *   + `convert_to_party_fund`: Giữ định mức tiền ăn buổi đó chuyển sang quỹ liên hoan lớp (không hoàn tiền trên hóa đơn).
 *   + `refund_to_parent`: Quy đổi tỷ trọng bữa cắt (Sáng 25%, Trưa 50%, Xế 25%, tối đa 100%/ngày) để khấu trừ tiền ăn kỳ thu kế tiếp.
 */

const mongoose = require('mongoose');

const VALID_CANCEL_MEALS = ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack'];

const ClassMealCancellationSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        index: true,
        default: null
    },
    cancellationCode: {
        type: String,
        required: true,
        trim: true,
        uppercase: true
    },
    classroomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Classroom',
        required: true,
        index: true
    },
    className: {
        type: String,
        trim: true,
        default: ''
    },
    targetDateKey: {
        type: String,
        required: true,
        match: /^\d{4}-\d{2}-\d{2}$/,
        index: true
    },
    targetDate: {
        type: Date,
        required: true
    },
    cancelledMeals: {
        type: [{
            type: String,
            enum: VALID_CANCEL_MEALS
        }],
        validate: {
            validator: (arr) => Array.isArray(arr) && arr.length > 0,
            message: 'Phải chọn ít nhất 1 bữa ăn cần báo cắt suất'
        }
    },
    scope: {
        type: String,
        enum: ['entire_class', 'selected_students'],
        default: 'entire_class'
    },
    studentIds: {
        type: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Student'
        }],
        default: []
    },
    studentNames: {
        type: [String],
        default: []
    },
    eventType: {
        type: String,
        enum: ['class_party', 'field_trip', 'birthday_event', 'school_event', 'other'],
        default: 'class_party'
    },
    title: {
        type: String,
        required: true,
        trim: true,
        maxlength: 160
    },
    reason: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ''
    },
    billingPolicy: {
        type: String,
        enum: ['convert_to_party_fund', 'refund_to_parent'],
        default: 'convert_to_party_fund'
    },
    // Tỷ trọng ngày ăn được khấu trừ (0 -> 1.0) khi billingPolicy === 'refund_to_parent'
    mealCreditWeight: {
        type: Number,
        min: 0,
        max: 1,
        default: 0
    },
    isLateAfterCutoff: {
        type: Boolean,
        default: false
    },
    status: {
        type: String,
        enum: ['approved', 'pending_approval', 'rejected', 'cancelled'],
        default: 'approved',
        index: true
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    createdByName: {
        type: String,
        required: true,
        trim: true
    },
    reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    reviewedByName: {
        type: String,
        trim: true,
        default: ''
    },
    reviewedAt: {
        type: Date,
        default: null
    },
    reviewNote: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ''
    }
}, {
    timestamps: true
});

ClassMealCancellationSchema.index(
    { tenantId: 1, cancellationCode: 1 },
    {
        name: 'tenantId_1_cancellationCode_1_unique',
        unique: true,
        partialFilterExpression: { tenantId: { $type: 'objectId' } }
    }
);

ClassMealCancellationSchema.index(
    { cancellationCode: 1 },
    {
        name: 'legacy_cancellationCode_1_unique',
        unique: true,
        partialFilterExpression: { tenantId: null }
    }
);

ClassMealCancellationSchema.index({ tenantId: 1, targetDateKey: 1, status: 1, classroomId: 1 });
ClassMealCancellationSchema.index({ tenantId: 1, classroomId: 1, targetDateKey: 1 });

module.exports = mongoose.model('ClassMealCancellation', ClassMealCancellationSchema);

