'use strict';

const mongoose = require('mongoose');

/**
 * Lưu phiên yêu cầu khôi phục mật khẩu ("Quên mật khẩu") với mã OTP băm SHA-256 một lần — [P0-6].
 */
const PasswordResetRequestSchema = new mongoose.Schema(
  {
    accountKind: { type: String, enum: ['school_user', 'platform_admin'], required: true },
    accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    identifierNormalized: { type: String, required: true, index: true },
    targetEmail: { type: String, required: true },
    codeHash: { type: String, required: true },
    failedAttempts: { type: Number, default: 0 },
    used: { type: Boolean, default: false },
    lastSentAt: { type: Date, default: Date.now },
    requestedIp: { type: String, default: '' },
    expiresAt: { type: Date, required: true }
  },
  { timestamps: true, collection: 'password_reset_requests' }
);

PasswordResetRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
PasswordResetRequestSchema.index({ accountKind: 1, accountId: 1, used: 1 });

module.exports = mongoose.model('PasswordResetRequest', PasswordResetRequestSchema);
