const mongoose = require('mongoose');

const FeeScheduleSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    campusCode: { type: String, trim: true, uppercase: true, default: '' },
    campus: { type: String, trim: true, default: '' },
    period: { type: String, required: true },
    classroomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom', default: null },
    classroomName: { type: String, default: '' },
    tuitionBase: { type: Number, required: true, min: 0 },
    mealFee: { type: Number, default: 0, min: 0 },
    busFee: { type: Number, default: 0, min: 0 },
    extraFee: { type: Number, default: 0, min: 0 },
    additionalItems: [{ name: { type: String, required: true }, amount: { type: Number, required: true, min: 0 } }],
    discount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, default: 0, min: 0 },
    dueDate: { type: Date, required: true },
    note: { type: String, default: '', maxlength: 1000 },
    isActive: { type: Boolean, default: true, index: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

FeeScheduleSchema.index(
    { tenantId: 1, period: 1, campusCode: 1, classroomId: 1 },
    { name: 'tenantId_1_period_1_campusCode_1_classroomId_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
FeeScheduleSchema.index(
    { period: 1, campusCode: 1, classroomId: 1 },
    { name: 'legacy_period_1_campusCode_1_classroomId_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('FeeSchedule', FeeScheduleSchema);
