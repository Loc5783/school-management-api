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
  // Phạm vi quản trị phân hiệu: 'all' = Trụ sở Cơ sở chính (xem toàn trường), 'campus' = Khóa cứng trong 1 phân hiệu
  campusScope: {
    type: String,
    enum: ['all', 'campus', ''],
    default: ''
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
    campus: {
      type: String,
      trim: true,
      default: ''
    },
    campusCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: ''
    },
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
  // Lần thay đổi quyền truy cập gần nhất (Tạm ngưng / Mở lại / Thu hồi / Khôi phục) — hiển thị minh bạch trên giao diện.
  // NOTE: Lịch sử đầy đủ vẫn nằm trong AuditLog; đây chỉ là bản tóm tắt mới nhất để không phải join khi liệt kê.
  accessStatusInfo: {
    action: { type: String, enum: ['', 'suspended', 'resumed', 'revoked', 'restored'], default: '' },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    changedAt: { type: Date, default: null },
    changedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    changedByName: { type: String, trim: true, default: '' }
  },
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
  accessEndsAt: { type: Date, default: null },
  // Thông tin phục vụ xuất/in Phiếu bàn giao tài khoản mới cấp hoặc cấp lại mật khẩu (cô lập theo trường)
  handoverSlip: {
    issuedAt: { type: Date, default: null, index: true },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    issuedByName: { type: String, trim: true, default: '' },
    issueType: {
      type: String,
      enum: ['new_account', 'password_reset', 'auto_parent', ''],
      default: ''
    },
    encryptedPassword: {
      iv: { type: String, default: '', select: false },
      tag: { type: String, default: '', select: false },
      cipherText: { type: String, default: '', select: false }
    },
    deliveredAt: { type: Date, default: null },
    deliveredByName: { type: String, trim: true, default: '' },
    passwordChangedByUser: { type: Boolean, default: false }
  },
  // Cài đặt bảo mật cá nhân (hỗ trợ khuyến nghị / bật 2FA qua Email cho Admin trường & Kế toán — [P0-6])
  securitySettings: {
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorMethod: { type: String, enum: ['email'], default: 'email' },
    mustChangePassword: { type: Boolean, default: false }
  }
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
    if (typeof this.profile.email === 'string') {
      this.profile.email = this.profile.email.trim().toLowerCase();
    }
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

// Multi-tenant partial unique index cho Email tài khoản (chỉ áp dụng khi profile.email là chuỗi khác rỗng,
// cho phép các tài khoản chưa khai báo email cùng tồn tại mà không xung đột):
UserSchema.index(
  { tenantId: 1, 'profile.email': 1 },
  {
    name: 'tenantId_1_profile.email_1',
    unique: true,
    partialFilterExpression: {
      'profile.email': { $type: 'string', $gt: '' }
    }
  }
);

UserSchema.index({ tenantId: 1, status: 1 });
// Chỉ mục kép tối ưu phân trang & sắp xếp mới nhất cho danh sách 3.000–4.000+ tài khoản Phụ huynh & Nhân sự
UserSchema.index({ tenantId: 1, role: 1, status: 1, createdAt: -1 });
UserSchema.index({ tenantId: 1, role: 1, createdAt: -1 });
// Chỉ mục toàn cục (non-unique) phục vụ kiểm tra trùng tài khoản/email trên toàn hệ thống và đăng nhập không cần mã trường
UserSchema.index({ username: 1 }, { name: 'global_username_lookup_1' });
UserSchema.index({ 'profile.email': 1 }, { name: 'global_profile_email_lookup_1', sparse: true });
// Chỉ mục phục vụ tra cứu nhanh mối quan hệ 1 Phụ huynh – Nhiều Học sinh (1-N / N-N) và đối chiếu SĐT / Email không trùng lặp
UserSchema.index({ tenantId: 1, role: 1, 'parentInfo.studentIds': 1 });
UserSchema.index({ tenantId: 1, role: 1, 'profile.phone': 1 });
UserSchema.index({ tenantId: 1, role: 1, 'profile.email': 1 });

// Bảo vệ tuyệt đối: Không bao giờ cho phép passwordHash rò rỉ khi serialize sang JSON trả về Client
UserSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    return ret;
  }
});

module.exports = mongoose.model('User', UserSchema);
