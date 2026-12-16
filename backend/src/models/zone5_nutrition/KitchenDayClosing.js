const mongoose = require('mongoose');

const kitchenDayClosingSchema = new mongoose.Schema({
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
    campusCode: { type: String, trim: true, uppercase: true, default: 'CS-CHINH' },
    campus: { type: String, trim: true, default: 'Cơ sở chính' },
    dateKey: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    rows: [{
        classroomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom', required: true },
        className: String,
        planned: Number,
        cooked: Number,
        delivered: Number,
        received: Number,
        notes: [{ action: String, note: String }]
    }],
    stockMovements: [{
        ingredientId: { type: mongoose.Schema.Types.ObjectId, ref: 'IngredientMaster' },
        ingredientName: String,
        unit: String,
        exported: Number,
        returned: Number,
        spoiled: Number,
        adjusted: Number
    }],
    stockTransactions: [{
        transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryTransaction' },
        // Phải khai báo dạng { type: String }: khóa `type: String` trần làm Mongoose hiểu cả phần tử là chuỗi
        // -> chốt ngày có giao dịch kho bị CastError "Cast to [string] failed" tại stockTransactions.0.
        type: { type: String },
        ingredientName: String,
        quantity: Number,
        unit: String,
        batchNumber: String,
        sourceExportTransactionId: mongoose.Schema.Types.ObjectId,
        lotAllocations: [{ batchNumber: String, quantity: Number, unit: String }],
        reason: String,
        createdAt: Date
    }],
    // Snapshot học sinh thực tế sử dụng suất ăn tại thời điểm chốt sổ bếp (phục vụ đối soát Kế toán cuối tháng)
    studentMealSnapshot: [{
        studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
        studentName: String,
        classroomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom' },
        className: String,
        ateLunch: { type: Boolean, default: true },
        ateAfternoonSnack: { type: Boolean, default: true }
    }],
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    leftoverCookedCount: { type: Number, required: true, min: 0, default: 0 },
    disposedCookedCount: { type: Number, required: true, min: 0, default: 0 },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    closedAt: { type: Date, default: Date.now }
}, { timestamps: true });

// Mỗi phân hiệu chốt sổ bếp cuối ngày độc lập theo { tenantId, dateKey, campusCode }
kitchenDayClosingSchema.index(
    { tenantId: 1, dateKey: 1, campusCode: 1 },
    { name: 'tenantId_1_dateKey_1_campusCode_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
kitchenDayClosingSchema.index(
    { dateKey: 1, campusCode: 1 },
    { name: 'legacy_dateKey_1_campusCode_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('KitchenDayClosing', kitchenDayClosingSchema);
