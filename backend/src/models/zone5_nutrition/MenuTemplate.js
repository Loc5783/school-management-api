'use strict';

const mongoose = require('mongoose');

/**
 * Mô hình Bộ Thực đơn Tuần Mẫu Mặc định (Platform Menu Template) do SuperAdmin thiết lập.
 * - Dùng chung toàn hệ thống (không gắn cứng vào 1 `tenantId` đơn lẻ).
 * - Phân loại theo Độ tuổi (`nursery` Nhà trẻ < 3 tuổi / `preschool` Mẫu giáo 3–6 tuổi / `all` Toàn trường)
 *   và Mùa thực phẩm (`spring_summer` Xuân - Hè / `autumn_winter` Thu - Đông / `all_year` Quanh năm).
 * - Các trường thành viên có thể bấm 1 chạm để nạp toàn bộ món ăn từ Thứ Hai -> Thứ Sáu vào Thực đơn tuần
 *   của trường rồi điều chỉnh linh hoạt từng món nếu muốn.
 */
const TemplateMealItemSchema = new mongoose.Schema({
    dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
    dishName: { type: String, default: '' },
    calories: { type: Number, default: 0 },
    protein: { type: Number, default: 0 },
    fat: { type: Number, default: 0 },
    carbs: { type: Number, default: 0 },
    fiber: { type: Number, default: 0 },
    calciumMg: { type: Number, default: 0 },
    ironMg: { type: Number, default: 0 },
    zincMg: { type: Number, default: 0 },
    vitaminAMcg: { type: Number, default: 0 },
    vitaminCMg: { type: Number, default: 0 },
    vitaminDMcg: { type: Number, default: 0 },
    sodiumMg: { type: Number, default: 0 },
    servingSizeGram: { type: Number, default: 100 },
    allergens: [{ type: String, trim: true, lowercase: true }]
}, { _id: false });

const TemplateDaySchema = new mongoose.Schema({
    dayOfWeek: {
        type: String,
        enum: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
        required: true
    },
    breakfast: {
        items: [TemplateMealItemSchema],
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 }
    },
    morningSnack: {
        items: [TemplateMealItemSchema],
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 }
    },
    lunch: {
        mainDishes: [TemplateMealItemSchema],
        stirFryDishes: [TemplateMealItemSchema],
        soupDishes: [TemplateMealItemSchema],
        desserts: [TemplateMealItemSchema],
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 }
    },
    afternoonSnack: {
        items: [TemplateMealItemSchema],
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 }
    },
    totalCalories: { type: Number, default: 0 },
    totalProtein: { type: Number, default: 0 },
    totalFat: { type: Number, default: 0 },
    totalCarbs: { type: Number, default: 0 },
    totalFiber: { type: Number, default: 0 },
    totalCalciumMg: { type: Number, default: 0 },
    totalIronMg: { type: Number, default: 0 },
    totalZincMg: { type: Number, default: 0 },
    totalVitaminAMcg: { type: Number, default: 0 },
    totalVitaminCMg: { type: Number, default: 0 },
    totalVitaminDMcg: { type: Number, default: 0 },
    totalSodiumMg: { type: Number, default: 0 }
}, { _id: false });

const MenuTemplateSchema = new mongoose.Schema({
    code: {
        type: String,
        required: true,
        unique: true,
        uppercase: true,
        trim: true
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        trim: true,
        default: ''
    },
    targetAgeGroup: {
        type: String,
        enum: ['infant', 'nursery', 'preschool', 'all'],
        default: 'preschool',
        index: true
    },
    dietaryRegime: {
        type: String,
        enum: ['balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion'],
        default: 'balanced'
    },
    season: {
        type: String,
        enum: ['spring_summer', 'autumn_winter', 'all_year'],
        default: 'all_year',
        index: true
    },
    region: {
        type: String,
        enum: ['north', 'central', 'south', 'all_regions'],
        default: 'all_regions'
    },
    mealScheduleMode: {
        type: String,
        enum: ['standard_moet', 'full_boarding_breakfast'],
        default: 'full_boarding_breakfast'
    },
    legalBasisCodes: {
        type: [String],
        default: () => ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT']
    },
    legalCitationSummary: {
        type: String,
        trim: true,
        default: 'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'
    },
    nutritionGoalNote: {
        type: String,
        trim: true,
        default: ''
    },
    days: [TemplateDaySchema],
    averageNutrition: {
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        fiber: { type: Number, default: 0 },
        calciumMg: { type: Number, default: 0 },
        ironMg: { type: Number, default: 0 },
        zincMg: { type: Number, default: 0 },
        vitaminAMcg: { type: Number, default: 0 },
        vitaminCMg: { type: Number, default: 0 },
        vitaminDMcg: { type: Number, default: 0 },
        sodiumMg: { type: Number, default: 0 }
    },
    isDefault: {
        type: Boolean,
        default: false
    },
    status: {
        type: String,
        enum: ['active', 'inactive'],
        default: 'active',
        index: true
    },
    createdByName: {
        type: String,
        default: 'SuperAdmin Hệ thống'
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('MenuTemplate', MenuTemplateSchema);

