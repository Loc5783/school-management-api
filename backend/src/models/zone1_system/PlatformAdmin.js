const mongoose = require('mongoose');

const PlatformAdminSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  fullName: {
    type: String,
    trim: true,
    maxlength: 120,
    default: 'Quản trị Tổng Hệ thống (Đa trường)'
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: 160,
    default: ''
  },
  passwordHash: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['platform_lead', 'platform_support'],
    default: 'platform_support'
  },
  totpSecret: {
    type: String,
    required: true
  },
  totpSecretIv: {
    type: String,
    default: ''
  },
  totpSecretTag: {
    type: String,
    default: ''
  },
  authVersion: {
    type: Number,
    default: 0
  },
  lastUsedTotpStep: {
    type: Number,
    default: 0
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false
  },
  twoFactorMethod: {
    type: String,
    enum: ['totp', 'email'],
    default: 'totp'
  },
  totpEnabled: {
    type: Boolean,
    default: false
  },
  emailOtpEnabled: {
    type: Boolean,
    default: false
  },
  pendingTotpSecret: {
    type: String,
    default: ''
  },
  pendingEmailAddress: {
    type: String,
    trim: true,
    lowercase: true,
    default: ''
  },
  pendingEmailOtpHash: {
    type: String,
    default: ''
  },
  pendingEmailOtpExpiresAt: {
    type: Date,
    default: null
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'locked'],
    default: 'active'
  }
}, {
  timestamps: true,
  autoIndex: false,
  autoCreate: false
});

PlatformAdminSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.totpSecret;
    delete ret.totpSecretIv;
    delete ret.totpSecretTag;
    delete ret.pendingTotpSecret;
    delete ret.pendingEmailOtpHash;
    delete ret.pendingEmailOtpExpiresAt;
    return ret;
  }
});

PlatformAdminSchema.methods.toSafeObject = function() {
  return {
    _id: this._id,
    username: this.username,
    fullName: this.fullName || 'Quản trị Tổng Hệ thống (Đa trường)',
    email: this.email || '',
    role: this.role,
    authVersion: this.authVersion,
    twoFactorEnabled: Boolean(this.twoFactorEnabled),
    twoFactorMethod: this.twoFactorMethod || 'totp',
    totpEnabled: Boolean(this.totpEnabled || (this.twoFactorEnabled && this.twoFactorMethod !== 'email')),
    emailOtpEnabled: Boolean(this.emailOtpEnabled || (this.twoFactorEnabled && this.twoFactorMethod === 'email')),
    status: this.status,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

module.exports = mongoose.model('PlatformAdmin', PlatformAdminSchema);
