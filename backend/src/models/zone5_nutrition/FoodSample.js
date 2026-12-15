const mongoose = require('mongoose');

const FoodSampleSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        index: true
    },
    campusCode: {
        type: String,
        trim: true,
        uppercase: true,
        default: 'CS-CHINH',
        index: true
    },
    campus: {
        type: String,
        trim: true,
        default: 'Cơ sở chính'
    },
    sampleCode: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    mealDate: {
        type: Date,
        required: true
    },
    mealType: {
        type: String,
        enum: ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack', 'dinner'],
        required: true
    },
    dishName: {
        type: String,
        required: true,
        trim: true
    },
    dishCategory: {
        type: String,
        default: 'Món chính'
    },
    sampleWeightGram: {
        type: Number,
        required: true,
        default: 100 // Tối thiểu 100g thức ăn đặc hoặc 150ml thức ăn lỏng
    },
    sampleUnit: { type: String, enum: ['g', 'ml'], default: 'g' },
    storageTemperature: {
        type: Number,
        default: 4 // Nhiệt độ 2 - 8 độ C
    },
    storageFridge: {
        type: String,
        default: 'Tủ lưu mẫu chuyên dụng 01'
    },
    storedAt: {
        type: Date,
        default: Date.now
    },
    storedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    storedByName: {
        type: String,
        required: true
    },
    status: {
        type: String,
        enum: ['stored', 'disposed_normal', 'sent_to_lab', 'investigating'],
        default: 'stored'
    },
    disposedAt: Date,
    disposedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    disposedByName: String,
    disposeWitnessName: {
        type: String,
        trim: true,
        maxlength: 120,
        default: ''
    },
    disposalMethod: {
        type: String,
        trim: true,
        maxlength: 200,
        default: ''
    },
    minDisposeAt: {
        type: Date,
        default: function () {
            const base = this.storedAt ? new Date(this.storedAt).getTime() : Date.now();
            return new Date(base + 24 * 60 * 60 * 1000);
        }
    },
    sensoryEvaluation: {
        color: { type: String, default: 'Đạt chuẩn' },
        smell: { type: String, default: 'Thơm tự nhiên, không mùi lạ' },
        taste: { type: String, default: 'Bình thường' }
    },
    // Các trường pháp lý theo Phụ lục 2 - Quyết định 1246/QĐ-BYT của Bộ Y tế (Lưu mẫu thức ăn >= 24 giờ)
    sealCode: {
        type: String,
        trim: true,
        maxlength: 80,
        default: ''
    },
    witnessName: {
        type: String,
        trim: true,
        maxlength: 120,
        default: ''
    },
    servingsCount: {
        type: Number,
        min: 0,
        default: 30
    },
    isSterileContainer: {
        type: Boolean,
        default: true
    },
    notes: {
        type: String,
        default: ''
    }
}, {
    timestamps: true
});

FoodSampleSchema.index({ mealDate: -1 });
FoodSampleSchema.index({ status: 1 });
FoodSampleSchema.index(
    { tenantId: 1, sampleCode: 1 },
    { name: 'tenantId_1_sampleCode_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
FoodSampleSchema.index(
    { sampleCode: 1 },
    { name: 'legacy_sampleCode_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('FoodSample', FoodSampleSchema);
