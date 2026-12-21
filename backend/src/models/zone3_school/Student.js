const mongoose = require('mongoose');
const {
    ETHNICITY_ENUM,
    normalizeEthnicity,
    BLOOD_TYPE_ENUM,
    normalizeBloodType,
    PARENT_RELATION_ENUM,
    normalizeParentRelation,
    PICKER_RELATION_ENUM,
    normalizePickerRelation,
    VEHICLE_TYPE_ENUM,
    normalizeVehicleType
} = require('../../constants/preschoolEnums');
const {
    HEALTH_DECLARATION_STATUS,
    normalizeAllergiesDeclaration,
    normalizeMedicalDeclaration,
    normalizeDietaryDeclaration
} = require('../../utils/healthDeclarationNormalizer');

const StudentStatusHistorySchema = new mongoose.Schema({
    fromStatus: String,
    toStatus: {
        type: String,
        enum: ['pending_admission', 'enrolled', 'temporarily_absent', 'withdrawn', 'transferred', 'graduated'],
        required: true
    },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    effectiveDate: { type: Date, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedByName: { type: String, required: true },
    changedAt: { type: Date, default: Date.now, required: true }
}, { _id: false });

const StudentSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    studentCode: {
        type: String,
        trim: true,
        uppercase: true,
        required: true,
        immutable: false,
        match: /^[A-Z0-9_-]{1,30}$/
    },
    // Mã định danh cá nhân / mã Bộ GD&ĐT của học sinh (tùy chọn, phục vụ quản lý hồ sơ liên thông)
    identityCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 40,
        default: ''
    },
    // Mã số thẻ Bảo hiểm Y tế (BHYT) của trẻ
    healthInsuranceCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 30,
        default: ''
    },
    // Nhóm máu phục vụ sơ cấp cứu và hồ sơ y tế học đường
    bloodType: {
        type: String,
        trim: true,
        uppercase: true,
        enum: BLOOD_TYPE_ENUM,
        set: normalizeBloodType,
        default: ''
    },
    fullName: {
        type: String,
        required: true,
        trim: true
    },
    // Tên thân mật ở nhà / Biệt danh gọi bé tại lớp mầm non (VD: Bánh Mì, Sóc, Bơ, Rô, Pip...)
    nickname: {
        type: String,
        trim: true,
        maxlength: 50,
        default: ''
    },
    birthDate: {
        type: Date,
        required: true
    },
    gender: {
        type: String,
        enum: ['male', 'female'],
        required: true
    },
    address: String,
    nationality: { type: String, trim: true, default: 'Việt Nam' },
    ethnicity: { type: String, trim: true, enum: ETHNICITY_ENUM, set: normalizeEthnicity, default: 'Kinh' },
    birthPlace: { type: String, trim: true, default: '' },
    avatar: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    classroomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Classroom',
        required: true
    },
    className: {
        type: String,   // Lưu kèm để tránh JOIN
        default: ''
    },
    // Mã định danh dùng cho điểm danh tự động. Chỉ lưu mã tham chiếu,
    // không lưu dữ liệu sinh trắc học/khuôn mặt thô.
    attendanceCardId: {
        type: String,
        trim: true,
        uppercase: true
    },
    faceProfileId: {
        type: String,
        trim: true
    },
    schoolYear: {
        type: String,
        default: '2025-2026'
    },
    parents: [{
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null
        },
        fullName: {
            type: String,
            required: true,
            trim: true
        },
        phone: {
            type: String,
            trim: true,
            default: ''
        },
        email: {
            type: String,
            trim: true,
            lowercase: true,
            default: ''
        },
        relationship: {
            type: String,
            enum: PARENT_RELATION_ENUM,
            set: normalizeParentRelation,
            default: 'guardian'
        },
        isPrimary: {
            type: Boolean,
            default: false
        }
    }],
    authorizedPickers: [{
        fullName: String,
        phone: String,
        relationship: { type: String, trim: true, enum: PICKER_RELATION_ENUM, set: normalizePickerRelation, default: 'Người thân' },
        identityCard: String,
        photoURL: String,
        vehicleType: { type: String, trim: true, enum: VEHICLE_TYPE_ENUM, set: normalizeVehicleType, default: '' },
        vehiclePlate: { type: String, trim: true, uppercase: true, maxlength: 20, default: '' },
        isActive: {
            type: Boolean,
            default: true
        }
    }],
    allergies: [{
        allergen: String,
        severity: {
            type: String,
            enum: ['mild', 'moderate', 'severe', 'anaphylaxis'],
            set: (v) => (['mild', 'moderate', 'severe', 'anaphylaxis'].includes(String(v || '').trim()) ? String(v).trim() : 'moderate'),
            default: 'moderate'
        },
        note: String
    }],
    // Chế độ ăn kiêng đặc thù (lưu mã trung lập theo chuẩn tối thiểu hóa dữ liệu cá nhân Luật 91/2025 & NĐ 356/2025)
    dietaryRestrictions: {
        type: [{
            type: String,
            enum: [
                'vegetarian',
                'vegetarian_lunar',
                'no_pork',
                'no_beef',
                'no_seafood',
                'no_allium',
                'low_sugar_no_spicy',
                'g6pd_deficiency'
            ]
        }],
        default: []
    },
    dietaryNote: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ''
    },
    // Độ mềm / kết cấu thức ăn của trẻ (regular: cơm thường, soft_rice: cơm nát/mềm, porridge_pureed: cháo/xay nhuyễn)
    foodTexture: {
        type: String,
        enum: ['regular', 'soft_rice', 'porridge_pureed'],
        default: 'regular'
    },
    // Cơ chế phục vụ suất ăn cho trẻ tại trường:
    // - 'school_kitchen': Ăn suất của Bếp trường (tự tách khay thay thế riêng nếu ngày đó trùng món dị ứng/kiêng khem)
    // - 'bring_own_meal': Phụ huynh gửi đồ ăn riêng mang theo -> Loại trừ khỏi tổng suất Bếp nấu của lớp
    mealProvisionMode: {
        type: String,
        enum: ['school_kitchen', 'bring_own_meal'],
        default: 'school_kitchen'
    },
    // Xác nhận đồng thuận xử lý dữ liệu trẻ em của Cha/Mẹ/Người giám hộ (Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP — [P0-7])
    parentalConsent: {
        consented: { type: Boolean, default: false },
        guardianName: { type: String, trim: true, maxlength: 120, default: '' },
        guardianRelationship: {
            type: String,
            enum: ['father', 'mother', 'guardian', ''],
            default: ''
        },
        consentMethod: {
            type: String,
            trim: true,
            default: ''
        },
        consentedAt: { type: Date, default: null },
        evidenceFileUrl: { type: String, trim: true, maxlength: 1000, default: '' },
        recordedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        recordedByName: { type: String, trim: true, maxlength: 120, default: '' },
        consentedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        consentedByName: { type: String, trim: true, default: '' },
        policyVersion: { type: String, trim: true, default: 'LUAT91-2025-ND356-2025' }
    },
    disease: {
        name: String,
        description: String,
        medication: String,
        note: String
    },
    // Trạng thái khai báo Y tế / Dị ứng / Chế độ ăn: phân biệt rõ 'unreported' (Chưa khai báo) với 'confirmed_none' (Đã xác nhận không có)
    healthDeclarations: {
        allergyStatus: {
            type: String,
            enum: Object.values(HEALTH_DECLARATION_STATUS),
            default: HEALTH_DECLARATION_STATUS.UNREPORTED
        },
        medicalStatus: {
            type: String,
            enum: Object.values(HEALTH_DECLARATION_STATUS),
            default: HEALTH_DECLARATION_STATUS.UNREPORTED
        },
        dietaryStatus: {
            type: String,
            enum: Object.values(HEALTH_DECLARATION_STATUS),
            default: HEALTH_DECLARATION_STATUS.UNREPORTED
        }
    },
    // Sổ theo dõi tiêm chủng của học sinh
    vaccinations: {
        type: [{
            vaccineName: { type: String, required: true, trim: true, maxlength: 150 },
            doseNumber: { type: Number, min: 1, max: 20, default: 1 },
            vaccinatedDate: { type: Date },
            status: {
                type: String,
                enum: ['completed', 'scheduled', 'missed'],
                default: 'completed'
            },
            facility: { type: String, trim: true, maxlength: 150, default: '' },
            note: { type: String, trim: true, maxlength: 500, default: '' },
            recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
            recordedByName: { type: String, default: '' },
            recordedAt: { type: Date, default: Date.now }
        }],
        default: []
    },
    // Biểu đồ / Sổ theo dõi cân nặng & chiều cao định kỳ theo tháng (YYYY-MM)
    growthRecords: {
        type: [{
            month: {
                type: String,
                required: true,
                trim: true,
                match: /^\d{4}-(0[1-9]|1[0-2])$/
            },
            measuredAt: { type: Date, default: Date.now },
            weightKg: { type: Number, required: true, min: 1, max: 120 },
            heightCm: { type: Number, required: true, min: 30, max: 200 },
            bmi: { type: Number, min: 1, max: 120 },
            nutritionStatus: { type: String, trim: true, maxlength: 80, default: 'Bình thường' },
            note: { type: String, trim: true, maxlength: 500, default: '' },
            recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
            recordedByName: { type: String, default: '' }
        }],
        default: []
    },
    emergencyContact: {
        name: String,
        phone: String,
        relationship: String
    },
    enrollmentDate: {
        type: Date,
        default: Date.now
    },
    admissionDate: {
        type: Date
    },
    exitDate: {
        type: Date
    },
    status: {
        type: String,
        enum: ['pending_admission', 'enrolled', 'temporarily_absent', 'withdrawn', 'transferred', 'graduated'],
        default: 'enrolled'
    },
    statusHistory: {
        type: [StudentStatusHistorySchema],
        default: []
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    dailyReports: {
        type: [{
            reportDate: {
                type: Date,
                default: Date.now
            },
            activities: String,
            meals: String,
            sleep: String,
            health: String,
            photos: [String],
            recordedBy: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User'
            },
            recordedByName: String,
            sentAt: Date
        }],
        default: []
    }
}, {
    timestamps: true
});

// Indexes
StudentSchema.index({ classroomId: 1 });
StudentSchema.index({ status: 1 });
StudentSchema.index({ fullName: 'text' });
StudentSchema.index({ tenantId: 1, identityCode: 1 });
// Multi-tenant studentCode unique index
StudentSchema.index({ tenantId: 1, studentCode: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: { $type: 'objectId' } }
});
// Legacy backward compatibility unique index
StudentSchema.index({ studentCode: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: null }
});

// Multi-tenant attendanceCardId unique index
StudentSchema.index({ tenantId: 1, attendanceCardId: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: { $type: 'objectId' }, attendanceCardId: { $type: 'string', $gt: '' } }
});
StudentSchema.index({ attendanceCardId: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: null, attendanceCardId: { $type: 'string', $gt: '' } }
});

// Multi-tenant faceProfileId unique index
StudentSchema.index({ tenantId: 1, faceProfileId: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: { $type: 'objectId' }, faceProfileId: { $type: 'string', $gt: '' } }
});
StudentSchema.index({ faceProfileId: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: null, faceProfileId: { $type: 'string', $gt: '' } }
});

StudentSchema.index({ tenantId: 1, classroomId: 1, status: 1 });
StudentSchema.index({ tenantId: 1, status: 1, fullName: 1 });
StudentSchema.index({ tenantId: 1, schoolYear: 1, status: 1 });
StudentSchema.index({ classroomId: 1, status: 1, fullName: 1 });
StudentSchema.index({ tenantId: 1, 'parents.phone': 1 });
StudentSchema.index({ tenantId: 1, 'parents.email': 1 });
StudentSchema.index({ tenantId: 1, 'parents.userId': 1 });

// Chuẩn hóa các trường Enum & ràng buộc Phụ huynh 1 chính (isPrimary) trước khi kiểm tra CSDL
StudentSchema.pre('validate', function () {
    this.ethnicity = normalizeEthnicity(this.ethnicity);
    if (this.attendanceCardId !== undefined) {
        const cleanCard = String(this.attendanceCardId || '').replace(/[\u0000-\u001F\u007F\s]+/g, '').trim().toUpperCase();
        this.attendanceCardId = cleanCard || undefined;
    }
    if (Array.isArray(this.parents) && this.parents.length > 0) {
        let primaryAssigned = false;
        this.parents.forEach((parent) => {
            if (!parent) return;
            parent.phone = String(parent.phone || '').trim();
            parent.email = String(parent.email || '').trim().toLowerCase();
            if (parent.isPrimary && !primaryAssigned) {
                primaryAssigned = true;
            } else if (parent.isPrimary && primaryAssigned) {
                parent.isPrimary = false;
            }
        });
        // Luôn bảo đảm Phụ huynh 1 (hoặc người đầu tiên trong danh sách) là người đại diện chính (isPrimary = true)
        if (!primaryAssigned && this.parents[0]) {
            this.parents[0].isPrimary = true;
        } else if (primaryAssigned) {
            const primaryIdx = this.parents.findIndex((p) => p && p.isPrimary);
            if (primaryIdx > 0) {
                const [primaryItem] = this.parents.splice(primaryIdx, 1);
                this.parents.unshift(primaryItem);
            }
        }
    }
    if (Array.isArray(this.authorizedPickers)) {
        this.authorizedPickers.forEach((picker) => {
            if (!picker) return;
            picker.relationship = normalizePickerRelation(picker.relationship);
            picker.vehicleType = normalizeVehicleType(picker.vehicleType);
        });
    }
    if (this.emergencyContact && this.emergencyContact.relationship) {
        this.emergencyContact.relationship = normalizePickerRelation(this.emergencyContact.relationship);
    }

    // Chuẩn hóa Dị ứng, Bệnh lý & Chế độ ăn: loại bỏ giá trị phủ định ("Không", "Ko", "N/A", "-"...) và không gán mức độ khi rỗng [P0-1]
    const currentStatuses = this.healthDeclarations || {};
    const normAllergy = normalizeAllergiesDeclaration(this.allergies, {
        declaredStatus: currentStatuses.allergyStatus
    });
    this.allergies = normAllergy.allergies;

    const normMedical = normalizeMedicalDeclaration(this.disease, {
        declaredStatus: currentStatuses.medicalStatus
    });
    this.disease = normMedical.disease;

    const normDietary = normalizeDietaryDeclaration(
        {
            dietaryRestrictions: this.dietaryRestrictions,
            dietaryNote: this.dietaryNote,
            foodTexture: this.foodTexture,
            mealProvisionMode: this.mealProvisionMode
        },
        { declaredStatus: currentStatuses.dietaryStatus }
    );
    this.dietaryRestrictions = normDietary.dietaryRestrictions;
    this.dietaryNote = normDietary.dietaryNote;
    this.foodTexture = normDietary.foodTexture;
    this.mealProvisionMode = normDietary.mealProvisionMode;

    this.healthDeclarations = {
        allergyStatus: normAllergy.status,
        medicalStatus: normMedical.status,
        dietaryStatus: normDietary.status
    };
});

// Middleware tự động gán className theo đúng phạm vi trường (tenantId) trước khi lưu
StudentSchema.pre('save', async function () {
    if (this.classroomId && (this.isNew || this.isModified('classroomId') || !this.className)) {
        const Classroom = mongoose.model('Classroom');
        const query = { _id: this.classroomId };
        if (this.tenantId) {
            query.tenantId = this.tenantId;
        }
        const classroom = await Classroom.findOne(query).select('name').lean();
        if (classroom) {
            this.className = classroom.name;
        }
    }
    if (!this.admissionDate && this.enrollmentDate) this.admissionDate = this.enrollmentDate;
});

module.exports = mongoose.model('Student', StudentSchema);
