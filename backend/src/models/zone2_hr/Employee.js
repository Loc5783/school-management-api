const mongoose = require('mongoose');
const {
    DEPARTMENT_ENUM,
    DEFAULT_DEPARTMENT_BY_POSITION,
    getDepartmentLabel,
    normalizeDepartmentCode,
    DEGREE_ENUM,
    normalizeDegreeCode,
    FAMILY_RELATION_ENUM,
    normalizeFamilyRelationCode,
    normalizeMaritalStatus,
    ID_CARD_ISSUE_PLACE_ENUM,
    normalizeIdCardIssuePlace,
    BANK_ENUM,
    normalizeBankCode,
    ETHNICITY_ENUM,
    normalizeEthnicity,
    HR_HEALTH_STATUS_ENUM,
    normalizeHrHealthStatus,
    HR_MEDIA_CATEGORY_ENUM,
    normalizeHrMediaCategory
} = require('../../constants/preschoolEnums');

const EmployeeMediaAttachmentSchema = new mongoose.Schema({
    category: {
        type: String,
        enum: HR_MEDIA_CATEGORY_ENUM,
        set: normalizeHrMediaCategory,
        default: 'OTHER'
    },
    title: {
        type: String,
        trim: true,
        maxlength: 160,
        default: ''
    },
    mediaType: {
        type: String,
        enum: ['image', 'pdf', 'video', 'audio'],
        required: true
    },
    mimeType: {
        type: String,
        trim: true,
        default: ''
    },
    filename: {
        type: String,
        trim: true,
        default: ''
    },
    externalUrl: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: ''
    },
    sizeBytes: {
        type: Number,
        min: 0,
        default: 0
    },
    uploadedAt: {
        type: Date,
        default: Date.now
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    }
}, { _id: true });

const EmployeeSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    employeeCode: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    fullName: {
        type: String,
        required: true,
        trim: true
    },
    avatarUrl: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: ''
    },
    gender: {
        type: String,
        enum: ['male', 'female', 'other', null],
        set: (v) => (v === '' || v == null ? null : String(v).trim()),
        default: null
    },
    birthDate: Date,
    phone: {
        type: String,
        trim: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true
    },
    address: String,
    hometown: {
        type: String,
        trim: true,
        default: ''
    },
    ethnicity: {
        type: String,
        trim: true,
        enum: ETHNICITY_ENUM,
        set: normalizeEthnicity,
        default: 'Kinh'
    },
    idCard: {
        type: String,
        trim: true,
        default: ''
    },
    idCardIssueDate: {
        type: Date,
        default: null
    },
    idCardIssuePlace: {
        type: String,
        trim: true,
        enum: ID_CARD_ISSUE_PLACE_ENUM,
        set: normalizeIdCardIssuePlace,
        default: ''
    },
    taxCode: {
        type: String,
        trim: true,
        default: ''
    },
    socialInsuranceNumber: {
        type: String,
        trim: true,
        default: ''
    },
    familyInfo: {
        maritalStatus: {
            type: String,
            enum: ['single', 'married', 'other', ''],
            set: normalizeMaritalStatus,
            default: ''
        },
        spouseName: { type: String, trim: true, default: '' },
        spousePhone: { type: String, trim: true, default: '' },
        childrenCount: { type: Number, min: 0, max: 20, default: 0 },
        emergencyContactName: { type: String, trim: true, default: '' },
        emergencyContactRelation: {
            type: String,
            trim: true,
            enum: FAMILY_RELATION_ENUM,
            set: normalizeFamilyRelationCode,
            default: ''
        },
        emergencyContactPhone: { type: String, trim: true, default: '' },
        familyNote: { type: String, trim: true, maxlength: 500, default: '' }
    },
    departmentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department'
    },
    departmentCode: {
        type: String,
        trim: true,
        enum: DEPARTMENT_ENUM,
        set: (v) => normalizeDepartmentCode(v),
        default: ''
    },
    departmentName: String,
    // Phân hiệu / Cơ sở làm việc chính trong trường (hỗ trợ đồng bộ máy chấm công theo từng phân hiệu)
    campus: {
        type: String,
        trim: true,
        maxlength: 120,
        default: 'Cơ sở chính'
    },
    campusCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 40,
        default: 'CS-CHINH'
    },
    position: {
        type: String,
        enum: [
            'principal',
            'vice_principal',
            'general_supervisor',
            'youth_leader',
            'head_teacher',
            'teacher',
            'assistant_teacher',
            'chief_accountant',
            'accountant',
            'head_chef',
            'chef',
            'kitchen_helper',
            'hr',
            'office_admin',
            'nurse',
            'security',
            'cleaner',
            'maintenance',
            'driver'
        ],
        required: true,
        default: 'teacher'
    },
    // Lương được phân loại theo vai trò; tổ/bộ phận chỉ phục vụ cơ cấu nội bộ.
    payrollRole: {
        type: String,
        enum: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'],
        required: true,
        default: 'teacher'
    },
    qualification: {
        degree: { type: String, enum: DEGREE_ENUM, set: normalizeDegreeCode, default: '' },
        major: { type: String, trim: true, default: '' },
        institution: { type: String, trim: true, maxlength: 200, default: '' },
        graduationYear: Number,
        pedagogicalCert: { type: String, trim: true, maxlength: 200, default: '' },
        certificatesNote: { type: String, trim: true, maxlength: 500, default: '' }
    },
    healthCheck: {
        lastCheckDate: { type: Date, default: null },
        expiryDate: { type: Date, default: null },
        status: {
            type: String,
            enum: HR_HEALTH_STATUS_ENUM,
            set: normalizeHrHealthStatus,
            default: ''
        },
        facility: { type: String, trim: true, maxlength: 200, default: '' },
        note: { type: String, trim: true, maxlength: 500, default: '' }
    },
    notes: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: ''
    },
    mediaAttachments: {
        type: [EmployeeMediaAttachmentSchema],
        default: []
    },
    contractType: {
        type: String,
        enum: ['probation', 'fixed_1_year', 'fixed_3_year', 'indefinite', null],
        set: (v) => (v === '' || v == null ? null : String(v).trim()),
        default: null
    },
    contractNumber: { type: String, trim: true },
    contractSignedDate: Date,
    contractStartDate: Date,
    startDate: {
        type: Date,
        default: null
    },
    endDate: Date,
    salaryConfig: {
        baseSalary: { type: Number, required: true, default: 0 },
        lowMonthlySalaryConfirmed: { type: Boolean, default: false },
        standardWorkDays: { type: Number, min: 1, max: 31, default: 26 },
        positionAllowance: { type: Number, default: 0 },
        lunchAllowance: { type: Number, default: 0 },
        bankAccount: {
            bankName: { type: String, enum: BANK_ENUM, set: normalizeBankCode, default: '' },
            accountNumber: String,
            accountHolder: String
        }
    },
    status: {
        type: String,
        enum: ['active', 'on_leave', 'resigned'],
        default: 'active'
    }
}, {
    timestamps: true
});

// Tự động chuẩn hóa các trường Enum để không bao giờ xảy ra lỗi sai lệch tên Tổ/Bộ phận, Bằng cấp, Quan hệ hay Ngân hàng
EmployeeSchema.pre('validate', function () {
    const resolvedDept = normalizeDepartmentCode(
        this.departmentCode || this.departmentName,
        this.position || DEFAULT_DEPARTMENT_BY_POSITION.teacher
    );
    this.departmentCode = resolvedDept;
    if (resolvedDept && !this.departmentId) {
        this.departmentName = getDepartmentLabel(resolvedDept, this.position);
    }
    this.ethnicity = normalizeEthnicity(this.ethnicity);
    this.idCardIssuePlace = normalizeIdCardIssuePlace(this.idCardIssuePlace);
    if (this.qualification) {
        this.qualification.degree = normalizeDegreeCode(this.qualification.degree);
    }
    if (this.healthCheck) {
        this.healthCheck.status = normalizeHrHealthStatus(this.healthCheck.status);
    }
    if (this.familyInfo) {
        this.familyInfo.emergencyContactRelation = normalizeFamilyRelationCode(
            this.familyInfo.emergencyContactRelation
        );
    }
    if (this.salaryConfig?.bankAccount) {
        this.salaryConfig.bankAccount.bankName = normalizeBankCode(
            this.salaryConfig.bankAccount.bankName
        );
    }
});

EmployeeSchema.index({ tenantId: 1, employeeCode: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: { $type: 'objectId' } }
});
EmployeeSchema.index({ employeeCode: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: null }
});
EmployeeSchema.index({ departmentId: 1 });
EmployeeSchema.index(
    { tenantId: 1, userId: 1 },
    {
        name: 'tenantId_1_userId_1_unique',
        unique: true,
        partialFilterExpression: { tenantId: { $type: 'objectId' }, userId: { $type: 'objectId' } }
    }
);
EmployeeSchema.index(
    { userId: 1 },
    {
        name: 'legacy_userId_1_unique',
        unique: true,
        partialFilterExpression: { tenantId: null, userId: { $type: 'objectId' } }
    }
);
EmployeeSchema.index({ status: 1 });
EmployeeSchema.index({ position: 1 });
EmployeeSchema.index({ payrollRole: 1, status: 1 });
EmployeeSchema.index({ tenantId: 1, campus: 1, status: 1 });
EmployeeSchema.index({ tenantId: 1, status: 1, fullName: 1 });

module.exports = mongoose.model('Employee', EmployeeSchema);
