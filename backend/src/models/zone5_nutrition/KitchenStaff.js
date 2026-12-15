const mongoose = require('mongoose');

const KitchenStaffSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        index: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    fullName: {
        type: String,
        required: true,
        trim: true
    },
    staffCode: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    phone: {
        type: String,
        required: true,
        trim: true
    },
    position: {
        type: String,
        enum: ['head_chef', 'sous_chef', 'prep_cook', 'cleaner', 'dietitian', 'storekeeper'],
        required: true
    },
    foodSafetyCert: {
        certNumber: { type: String, default: '' },
        issueDate: Date,
        expiryDate: Date,
        issuingOrganization: { type: String, default: '' },
        // Do máy chủ tự tính từ Số giấy + Hạn (kitchenStaffComplianceService); mặc định "chưa có giấy tờ".
        isValid: { type: Boolean, default: false }
    },
    healthCheck: {
        checkDate: Date,
        expiryDate: Date,
        // Chỉ ghi kết luận khi có giấy khám thật (ngày khám, hạn khám lại, nơi khám).
        result: { type: String, default: '' },
        hospital: { type: String, default: '' }
    },
    shift: {
        type: String,
        enum: ['morning', 'afternoon', 'full_day'],
        default: 'morning'
    },
    assignedTasks: [{
        type: String,
        trim: true
    }],
    status: {
        type: String,
        enum: ['active', 'on_leave', 'resigned', 'inactive'],
        default: 'active'
    },
    notes: {
        type: String,
        default: ''
    }
}, {
    timestamps: true
});

KitchenStaffSchema.index({ position: 1 });
KitchenStaffSchema.index({ status: 1 });
KitchenStaffSchema.index(
    { tenantId: 1, staffCode: 1 },
    { name: 'tenantId_1_staffCode_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
KitchenStaffSchema.index(
    { staffCode: 1 },
    { name: 'legacy_staffCode_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('KitchenStaff', KitchenStaffSchema);
