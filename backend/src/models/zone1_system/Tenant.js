const crypto = require('crypto');
const mongoose = require('mongoose');

const TenantSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true
  },
  status: {
    type: String,
    enum: ['onboarding', 'active', 'suspended', 'terminated'],
    default: 'active'
  },
  // Lý do & thời điểm tạm ngưng hoạt động trường để truy vết kiểm toán và thông báo rõ cho người dùng trường
  suspendedReason: {
    type: String,
    trim: true,
    maxlength: 300,
    default: ''
  },
  suspendedAt: {
    type: Date,
    default: null
  },
  suspendedBy: {
    type: String,
    trim: true,
    default: ''
  },
  authVersion: {
    type: Number,
    default: 0
  },
  enabledModules: {
    type: [String],
    default: ['students', 'classrooms']
  },
  contactEmail: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  contactPhone: {
    type: String,
    trim: true,
    default: ''
  },
  address: {
    type: String,
    trim: true,
    default: ''
  },
  representativeName: {
    type: String,
    trim: true,
    default: ''
  },
  subscriptionPlan: {
    type: String,
    enum: ['trial', 'standard', 'professional', 'enterprise'],
    default: 'professional'
  },
  licenseExpiresAt: {
    type: Date,
    default: null
  },
  // [P3-12] Đánh dấu trường Dữ liệu thử / Demo / QA để loại khỏi thống kê ARR & quy mô thật mặc định
  isDemoTenant: {
    type: Boolean,
    default: false
  },
  // Mã hệ thống/cụm trường (ví dụ: 'HOANANG') để nhóm nhiều trường hoặc phân hiệu độc lập
  organizationCode: {
    type: String,
    trim: true,
    uppercase: true,
    default: ''
  },
  // Liên kết tới trường chính nếu Tenant này là một phân hiệu tách riêng mã đăng nhập
  parentTenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    default: null
  },
  // Danh sách các phân hiệu / cơ sở trực thuộc bên trong cùng một trường (do SuperAdmin khởi tạo/cấp Quota, Admin trường vận hành chi tiết)
  campuses: [{
    code: { type: String, trim: true, uppercase: true },
    name: { type: String, trim: true, required: true },
    address: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    managerName: { type: String, trim: true, default: '' },
    openTime: { type: String, trim: true, default: '07:00' },
    closeTime: { type: String, trim: true, default: '17:00' },
    maxClassrooms: { type: Number, min: 1, max: 200, default: 20 },
    maxStudents: { type: Number, min: 1, max: 20000, default: null },
    maxStaff: { type: Number, min: 1, max: 5000, default: null },
    campusAdminUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    vicePrincipalUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    isActive: { type: Boolean, default: true },
    // NOTE: Khóa do Quản trị Tổng (SuperAdmin) áp đặt — Admin trường KHÔNG tự mở lại được.
    // Khi bị khóa: toàn bộ nhân sự thuộc phân hiệu này (kể cả Admin Phân hiệu & Phó phụ trách Phân hiệu) bị chặn đăng nhập ngay.
    platformLocked: { type: Boolean, default: false },
    platformLockReason: { type: String, trim: true, maxlength: 300, default: '' },
    platformLockedAt: { type: Date, default: null },
    platformLockedBy: { type: String, trim: true, default: '' }
  }],
  // Hạn mức tài nguyên cấp phát cho trường (do SuperAdmin cấu hình)
  quotas: {
    maxCampuses: { type: Number, min: 1, max: 100, default: 10 },
    maxStudents: { type: Number, min: 10, max: 20000, default: 800 },
    maxStaff: { type: Number, min: 5, max: 5000, default: 200 }
  },
  // Khóa bí mật xác thực Webhook máy quét điểm danh riêng biệt cho từng trường (chống giả mạo gói tin từ bên ngoài)
  webhookSecret: {
    type: String,
    trim: true,
    default: () => crypto.randomBytes(24).toString('hex')
  },
  // Chính sách giá bản quyền SaaS thỏa thuận riêng cho từng trường (nếu ghi đè bảng giá chuẩn hệ thống)
  saasBilling: {
    useCustomBasePrice: { type: Boolean, default: false },
    customBasePricePerStudentYear: { type: Number, min: 0, max: 50000000, default: null },
    useCustomMinStudents: { type: Boolean, default: false },
    customMinBillableStudents: { type: Number, min: 0, max: 5000, default: null },
    discountPercent: { type: Number, min: 0, max: 100, default: 0 },
    billingNote: { type: String, trim: true, maxlength: 300, default: '' },
    // Cho phép SuperAdmin điều chỉnh giá riêng hoặc tặng miễn phí từng gói Add-on cho đúng trường này
    addonOverrides: [
      {
        moduleKey: { type: String, required: true, trim: true },
        pricingMode: {
          type: String,
          enum: ['free', 'per_student_year', 'flat_school_year'],
          default: 'per_student_year'
        },
        price: { type: Number, min: 0, max: 500000000, default: 0 }
      }
    ]
  },
  config: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, {
  timestamps: true,
  autoIndex: false,
  autoCreate: false,
  toJSON: {
    transform(_doc, ret) {
      delete ret.webhookSecret;
      return ret;
    }
  }
});

TenantSchema.index({ status: 1, createdAt: -1 });
TenantSchema.index({ subscriptionPlan: 1, createdAt: -1 });
TenantSchema.index({ name: 1 });
TenantSchema.index({ organizationCode: 1 });
TenantSchema.index({ parentTenantId: 1 });

module.exports = mongoose.model('Tenant', TenantSchema);
