const mongoose = require('mongoose');
const {
  DEPARTMENT_ENUM,
  normalizeDepartmentCode,
  ETHNICITY_ENUM,
  normalizeEthnicity,
  ID_CARD_ISSUE_PLACE_ENUM,
  normalizeIdCardIssuePlace,
  FAMILY_RELATION_ENUM,
  normalizeFamilyRelationCode,
  normalizeMaritalStatus
} = require('../../constants/preschoolEnums');

const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    trim: true
  },
  tenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    index: true
  },
  passwordHash: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr', 'parent'],
    required: true
  },
  // THÊM TRƯỜNG PERMISSIONS
  permissions: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Permission'
  }],
  profile: {
    fullName: {
      type: String,
      required: true
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'other', ''],
      set: (v) => (['male', 'female', 'other'].includes(String(v || '').trim()) ? String(v).trim() : ''),
      default: ''
    },
    birthDate: {
      type: Date,
      default: null
    },
    phone: String,
    email: String,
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
    }
  },
  employeeInfo: {
    employeeId: {
      type: String,
      trim: true,
      uppercase: true
    },
    hireDate: Date,
    baseSalary: Number,
    position: String,
    departmentCode: {
      type: String,
      trim: true,
      enum: DEPARTMENT_ENUM,
      set: (v) => normalizeDepartmentCode(v),
      default: ''
    }
  },
  parentInfo: {
    studentIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student'
    }],
    // Thông tin phụ huynh tự khai khi đăng ký; chỉ dùng để khoanh vùng
    // xác minh, không tự động cấp quyền xem bất kỳ hồ sơ học sinh nào.
    requestedClassroomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Classroom',
      default: null
    },
    registrationNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    }
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'suspended', 'locked'],
    default: 'active'
  },
  lastLogin: Date,
  // Incremented when a security-sensitive change must invalidate old tokens.
  authVersion: {
    type: Number,
    default: 0
  },
  // Incremented during classroom assignment or role changes to coordinate concurrent operations.
  assignmentVersion: {
    type: Number,
    default: 0
  },
  accessEndsAt: { type: Date, default: null }
}, {
  timestamps: true,
  autoIndex: false,
  autoCreate: false
});

// Normalize employeeId & Enum fields before validation
UserSchema.pre('validate', function() {
  if (this.employeeInfo?.employeeId !== undefined) {
    if (typeof this.employeeInfo.employeeId === 'string') {
      const trimmed = this.employeeInfo.employeeId.trim().toUpperCase();
      if (!trimmed) {
        this.employeeInfo.employeeId = undefined;
      } else {
        this.employeeInfo.employeeId = trimmed;
      }
    }
  }
  if (this.employeeInfo?.departmentCode !== undefined) {
    this.employeeInfo.departmentCode = normalizeDepartmentCode(
      this.employeeInfo.departmentCode,
      this.employeeInfo?.position || ''
    );
  }
  if (this.profile) {
    this.profile.ethnicity = normalizeEthnicity(this.profile.ethnicity);
    this.profile.idCardIssuePlace = normalizeIdCardIssuePlace(this.profile.idCardIssuePlace);
    if (this.profile.familyInfo) {
      this.profile.familyInfo.emergencyContactRelation = normalizeFamilyRelationCode(
        this.profile.familyInfo.emergencyContactRelation
      );
    }
  }
});

// Compound unique username for both legacy (tenantId: null) and multi-tenant (tenantId: ObjectId)
UserSchema.index(
  { tenantId: 1, username: 1 },
  {
    name: 'tenantId_1_username_1',
    unique: true
  }
);

// Multi-tenant partial unique index for employeeId (excludes missing/null/empty):
UserSchema.index(
  { tenantId: 1, 'employeeInfo.employeeId': 1 },
  {
    name: 'tenantId_1_employeeInfo.employeeId_1',
    unique: true,
    partialFilterExpression: {
      'employeeInfo.employeeId': { $type: 'string', $gt: '' }
    }
  }
);

UserSchema.index({ tenantId: 1, status: 1 });

module.exports = mongoose.model('User', UserSchema);
