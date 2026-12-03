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
