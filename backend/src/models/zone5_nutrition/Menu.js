const mongoose = require('mongoose');

const MealItemSchema = new mongoose.Schema({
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
    servingSizeGram: { type: Number, default: 0 },
    allergens: [{ type: String, trim: true, lowercase: true }],
    isSystemTemplate: { type: Boolean, default: false },
    notes: { type: String, default: '' }
}, { _id: false });

const DayMealSchema = new mongoose.Schema({
    dayOfWeek: {
        type: String,
        enum: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        required: true
    },
    date: {
        type: Date
    },
    breakfast: {
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
        dishName: { type: String, default: '' },
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        notes: { type: String, default: '' },
        items: [MealItemSchema]
    },
    morningSnack: {
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
        dishName: { type: String, default: '' },
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        notes: { type: String, default: '' },
        items: [MealItemSchema]
    },
    lunch: {
        mainDish: {
            dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
            dishName: { type: String, default: '' }
        },
        stirFryDish: {
            dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
            dishName: { type: String, default: '' }
        },
        soupDish: {
            dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
            dishName: { type: String, default: '' }
        },
        dessert: {
            dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
            dishName: { type: String, default: '' }
        },
        mainDishes: [MealItemSchema],
        stirFryDishes: [MealItemSchema],
        soupDishes: [MealItemSchema],
        desserts: [MealItemSchema],
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        notes: { type: String, default: '' },
        items: [MealItemSchema]
    },
    afternoonSnack: {
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
        dishName: { type: String, default: '' },
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        notes: { type: String, default: '' },
        items: [MealItemSchema]
    },
    dinner: {
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish' },
        dishName: { type: String, default: '' },
        calories: { type: Number, default: 0 },
        protein: { type: Number, default: 0 },
        fat: { type: Number, default: 0 },
        carbs: { type: Number, default: 0 },
        notes: { type: String, default: '' },
        items: [MealItemSchema]
    },
    totalCalories: {
        type: Number,
        default: 0
    },
    totalProtein: {
        type: Number,
        default: 0
    },
    totalFat: {
        type: Number,
        default: 0
    },
    totalCarbs: {
        type: Number,
        default: 0
    },
    totalFiber: { type: Number, default: 0 },
    totalCalciumMg: { type: Number, default: 0 },
    totalIronMg: { type: Number, default: 0 },
    totalZincMg: { type: Number, default: 0 },
    totalVitaminAMcg: { type: Number, default: 0 },
    totalVitaminCMg: { type: Number, default: 0 },
    totalVitaminDMcg: { type: Number, default: 0 },
    totalSodiumMg: { type: Number, default: 0 }
}, { _id: false });

const MenuSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        index: true
    },
    classroomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Classroom',
        required: true
    },
    className: {
        type: String,
        required: true
    },
    schoolYear: {
        type: String,
        default: '2025-2026'
    },
    weekNumber: {
        type: Number,
        required: true,
        min: 1,
        max: 53
    },
    startDate: {
        type: Date,
        required: true
    },
    endDate: {
        type: Date,
        required: true
    },
    dietaryType: {
        type: String,
        enum: ['standard', 'allergy_adjusted', 'medical_diet', 'custom'],
        default: 'standard'
    },
    menuScope: {
        type: String,
        enum: ['school_wide', 'campus_wide', 'preschool_group', 'nursery_group', 'single_class'],
        default: 'single_class'
    },
    campusCode: {
        type: String,
        trim: true,
        uppercase: true,
        default: '',
        index: true
    },
    campus: {
        type: String,
        trim: true,
        default: ''
    },
    sharedGroupKey: {
        type: String,
        trim: true,
        default: '',
        index: true
    },
    scopeLabel: {
        type: String,
        trim: true,
        default: ''
    },
    sourceTemplateId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'MenuTemplate',
        default: null
    },
    sourceTemplateName: {
        type: String,
        trim: true,
        default: ''
    },
    mealScheduleMode: {
        type: String,
        enum: ['standard_moet', 'full_boarding_breakfast'],
        default: 'full_boarding_breakfast'
    },
    // Lưu ý thẩm định dinh dưỡng lúc gửi duyệt (kcal / P:L:G / lặp món) cho người duyệt xem
    nutritionReviewWarnings: { type: [String], default: () => [] },
    legalBasisCodes: {
        type: [String],
        default: () => ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT']
    },
    legalCitationSummary: {
        type: String,
        trim: true,
        default: 'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'
    },
    medicalNotes: {
        type: String,
        default: ''
    },
    allergensExcluded: [{
        type: String,
        trim: true,
        lowercase: true
    }],
    days: [DayMealSchema],
    allergySubstitutions: [{
        allergen: { type: String, trim: true, lowercase: true, default: '' },
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish', default: null },
        dishName: { type: String, default: '' },
        replacementDishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish', default: null },
        replacementDishName: { type: String, default: '' },
        note: { type: String, default: '' }
    }],
    allergyWarnings: [{
        studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
        studentName: String,
        classroomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom' },
        className: { type: String, default: '' },
        allergenMatched: String,
        allergenCode: { type: String, default: '' },
        severity: { type: String, default: 'moderate' },
        diseaseMatched: String,
        dishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish', default: null },
        dishName: String,
        dayOfWeek: String,
        mealType: String,
        replacementDishId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dish', default: null },
        replacementDishName: { type: String, default: '' },
        replacementSafetyIssue: { type: String, default: '' },
        resolved: { type: Boolean, default: false }
    }],
    status: {
        type: String,
        enum: ['draft', 'pending_approval', 'published', 'archived'],
        default: 'draft'
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    createdByName: String,
    approvedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    approvedByName: String,
    approvalNote: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ''
    },
    auditTrail: [{
        action: {
            type: String,
            enum: ['created', 'updated', 'submitted', 'approved', 'returned', 'archived'],
            required: true
        },
        actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        actorName: { type: String, required: true },
        fromStatus: String,
        toStatus: String,
        reason: { type: String, trim: true, maxlength: 500, default: '' },
        occurredAt: { type: Date, default: Date.now, required: true }
    }]
}, {
    timestamps: true
});

MenuSchema.index(
    { tenantId: 1, classroomId: 1, schoolYear: 1, weekNumber: 1 },
    {
        name: 'tenantId_1_classroomId_1_schoolYear_1_weekNumber_1_active_unique',
        unique: true,
        partialFilterExpression: {
            tenantId: { $type: 'objectId' },
            status: { $in: ['draft', 'pending_approval', 'published'] }
        }
    }
);
MenuSchema.index(
    { classroomId: 1, schoolYear: 1, weekNumber: 1 },
    {
        name: 'legacy_classroomId_1_schoolYear_1_weekNumber_1_active_unique',
        unique: true,
        partialFilterExpression: {
            tenantId: null,
            status: { $in: ['draft', 'pending_approval', 'published'] }
        }
    }
);
MenuSchema.index({ tenantId: 1, status: 1, startDate: 1, endDate: 1 });
MenuSchema.index({ tenantId: 1, sharedGroupKey: 1, status: 1 });
MenuSchema.index({ startDate: 1, endDate: 1 });
MenuSchema.index({ status: 1 });

module.exports = mongoose.model('Menu', MenuSchema);
