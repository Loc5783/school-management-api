const mongoose = require('mongoose');

const DishSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        default: null,
        index: true
    },
    // Cờ đánh dấu món ăn thuộc Kho Chuẩn Dùng Chung do SuperAdmin ban hành (tenantId = null)
    isSystemTemplate: {
        type: Boolean,
        default: false,
        index: true
    },
    // Lưu tham chiếu món chuẩn gốc khi nhà trường bấm "Nhân bản & Tùy chỉnh riêng cho trường"
    sourceTemplateId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Dish',
        default: null
    },
    code: {
        type: String,
        trim: true,
        uppercase: true,
        default: ''
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    category: {
        type: String,
        enum: ['main_course', 'stir_fry', 'soup', 'snack', 'dessert', 'beverage', 'side_dish'],
        required: true
    },
    ageGroup: [{
        type: String,
        enum: ['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6', 'all'],
        default: ['all']
    }],
    calories: {
        type: Number,
        default: 0,
        min: 0
    },
    // Giá trị dinh dưỡng được hiểu trên một khẩu phần dành cho một trẻ,
    // không phải trên toàn bộ mẻ nấu.
    servingSizeGram: {
        type: Number,
        default: 100,
        min: 1
    },
    protein: {
        type: Number,
        default: 0,
        min: 0
    },
    fat: {
        type: Number,
        default: 0,
        min: 0
    },
    carbs: {
        type: Number,
        default: 0,
        min: 0
    },
    allergens: [{
        type: String,
        trim: true,
        lowercase: true
    }],
    ingredients: [{
        ingredientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'IngredientMaster'
        },
        ingredientCode: {
            type: String,
            trim: true,
            uppercase: true,
            default: ''
        },
        ingredientName: String,
        quantity: { type: Number, min: 0 },
        unit: String,
        calories: { type: Number, default: 0, min: 0 },
        protein: { type: Number, default: 0, min: 0 },
        fat: { type: Number, default: 0, min: 0 },
        carbs: { type: Number, default: 0, min: 0 }
    }],
    nutritionSourceMode: {
        type: String,
        enum: ['auto_from_ingredients', 'manual'],
        default: 'manual'
    },
    nutritionQualityNote: {
        type: String,
        trim: true,
        default: ''
    },
    recipe: {
        type: String,
        default: ''
    },
    // Hướng dẫn sơ chế an toàn thực phẩm (khử tanh, lọc xương, ngâm rửa...)
    prepInstructions: {
        type: String,
        trim: true,
        default: ''
    },
    // Các bước chế biến chi tiết theo quy trình bếp một chiều mầm non
    cookingSteps: [{
        type: String,
        trim: true
    }],
    // Hướng dẫn độ thô / kích thước cắt thái phù hợp cho từng lứa tuổi
    textureByAge: {
        infant: { type: String, trim: true, default: '' },
        nursery: { type: String, trim: true, default: '' },
        preschool: { type: String, trim: true, default: '' }
    },
    // Quy chuẩn lưu mẫu thức ăn 24h theo Quyết định 1246/QĐ-BYT của Bộ Y tế
    sampleRetentionRule: {
        type: String,
        trim: true,
        default: ''
    },
    // Nhóm đạm chủ đạo để thuật toán xoay vòng đạm không trùng lặp trong ngày/tuần
    primaryProteinGroup: {
        type: String,
        enum: ['pork', 'beef', 'poultry', 'fish', 'crustacean', 'egg', 'plant_soy', 'dairy', 'none'],
        default: 'none'
    },
    // Các chế độ dinh dưỡng khoa học phù hợp với món ăn
    suitableDietModes: [{
        type: String,
        enum: ['balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion']
    }],
    // Các vi chất dinh dưỡng nổi bật (Canxi, Sắt heme, DHA/Omega-3, Kẽm, Vitamin A/C...)
    micronutrientHighlights: [{
        type: String,
        trim: true
    }],
    // Thẻ đặc tính sinh hóa thực phẩm phục vụ kiểm tra tương kỵ / ngộ độc / cản trở hấp thu
    foodSafetyTags: [{
        type: String,
        trim: true,
        lowercase: true
    }],
    // Danh sách cảnh báo kỵ kết hợp thực phẩm / lưu ý an toàn VSATTP chuyên biệt của món
    incompatibilities: [{
        targetLabel: { type: String, trim: true, default: '' },
        severity: { type: String, enum: ['hard_block', 'caution'], default: 'caution' },
        timingRule: { type: String, trim: true, default: '' },
        reason: { type: String, trim: true, default: '' },
        symptomRisk: { type: String, trim: true, default: '' }
    }],
    // Lưu ý kiểm thực đầu vào & phòng ngừa ngộ độc thực phẩm
    foodSafetyNote: {
        type: String,
        trim: true,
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

DishSchema.index(
    { tenantId: 1, name: 1 },
    { name: 'tenantId_1_name_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
DishSchema.index(
    { name: 1, isSystemTemplate: 1 },
    { name: 'legacy_name_1_system_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
DishSchema.index(
    { code: 1 },
    {
        name: 'platform_dish_code_1_unique',
        unique: true,
        partialFilterExpression: { tenantId: null, isSystemTemplate: true, code: { $type: 'string', $gt: '' } }
    }
);
DishSchema.index({ tenantId: 1, isSystemTemplate: 1, status: 1, category: 1 });
DishSchema.index({ allergens: 1 });

module.exports = mongoose.model('Dish', DishSchema);
