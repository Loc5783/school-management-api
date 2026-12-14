const mongoose = require('mongoose');

const IngredientMasterSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        default: null,
        index: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    code: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    category: {
        type: String,
        enum: ['meat', 'seafood', 'vegetable', 'fruit', 'dry_grain', 'dairy', 'spice', 'other'],
        required: true
    },
    unit: {
        type: String,
        enum: ['kg', 'g', 'l', 'ml', 'piece', 'box', 'can', 'pack', 'quả', 'cái', 'lít', 'hộp', 'lon', 'gói', 'chai'],
        required: true
    },
    standardPrice: {
        type: Number,
        default: 0,
        min: 0
    },
    caloriesPer100g: {
        type: Number,
        default: 0,
        min: 0
    },
    proteinPer100g: {
        type: Number,
        default: 0,
        min: 0
    },
    fatPer100g: {
        type: Number,
        default: 0,
        min: 0
    },
    carbsPer100g: {
        type: Number,
        default: 0,
        min: 0
    },
    // Tỷ lệ phần thải bỏ không ăn được (%) theo Bảng Thành phần Thực phẩm Việt Nam (Bộ Y tế - Viện Dinh dưỡng 2017)
    refusePct: {
        type: Number,
        default: 0,
        min: 0,
        max: 90
    },
    // Vi chất thiết yếu & Chất xơ tính trên 100g thực phẩm ăn được
    fiberPer100g: { type: Number, default: 0, min: 0 },
    calciumMgPer100g: { type: Number, default: 0, min: 0 },
    ironMgPer100g: { type: Number, default: 0, min: 0 },
    zincMgPer100g: { type: Number, default: 0, min: 0 },
    vitaminAMcgPer100g: { type: Number, default: 0, min: 0 },
    vitaminCMgPer100g: { type: Number, default: 0, min: 0 },
    vitaminDMcgPer100g: { type: Number, default: 0, min: 0 },
    sodiumMgPer100g: { type: Number, default: 0, min: 0 },
    // Nguyên liệu trường tự khai: các chỉ số ĐÃ khai báo (chỉ số không có ở đây là "chưa khai", đang tính tạm = 0)
    declaredNutrients: { type: [String], default: undefined },
    // Căn cứ văn bản chuyên môn / pháp lý ban hành số liệu
    legalSourceCode: {
        type: String,
        trim: true,
        default: 'BANG_TPTP_VN_2017_BYT'
    },
    legalSourceCitation: {
        type: String,
        trim: true,
        default: 'Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng (Bộ Y tế, 2017)'
    },
    vnFoodGroupLabel: {
        type: String,
        trim: true,
        default: ''
    },
    isSystemStandard: {
        type: Boolean,
        default: false,
        index: true
    },
    minStockAlert: {
        type: Number,
        default: 5,
        min: 0
    },
    // Quy chuẩn bảo quản kho (Đồ tươi / Đồ mát / Đông lạnh / Đồ khô) & số ngày lưu tối đa tại bếp bán trú
    storageType: {
        type: String,
        enum: ['fresh', 'chilled', 'frozen', 'dry'],
        default: undefined
    },
    storageGroup: {
        type: String,
        trim: true,
        default: ''
    },
    maxStorageDays: {
        type: Number,
        min: 1,
        max: 365,
        default: undefined
    },
    allergens: [{
        type: String,
        trim: true,
        lowercase: true
    }],
    description: {
        type: String,
        default: ''
    },
    status: {
        type: String,
        enum: ['active', 'inactive'],
        default: 'active'
    }
}, {
    timestamps: true
});

IngredientMasterSchema.index({ category: 1 });
IngredientMasterSchema.index(
    { tenantId: 1, code: 1 },
    { name: 'tenantId_1_code_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
IngredientMasterSchema.index(
    { code: 1, isSystemStandard: 1 },
    { name: 'legacy_code_1_system_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
IngredientMasterSchema.index({ tenantId: 1, isSystemStandard: 1, status: 1, category: 1 });

module.exports = mongoose.model('IngredientMaster', IngredientMasterSchema);
