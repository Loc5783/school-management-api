'use strict';

const mongoose = require('mongoose');
const { getPlatformAuditContext } = require('../../utils/platformAuditContext');

/**
 * Nhật ký Kiểm toán Cấp Hệ thống (`PlatformAuditLog`).
 * Lưu vết đầy đủ: Ai thực hiện (`actorUsername`, `actorFullName`), Hành động gì (`action`, `details`),
 * Thời điểm chính xác (`occurredAt`) và Địa chỉ IP / Thiết bị (`ipAddress`, `userAgent`).
 */
const PlatformAuditLogSchema = new mongoose.Schema({
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PlatformAdmin',
    required: true,
    index: true
  },
  actorUsername: {
    type: String,
    required: true
  },
  actorFullName: {
    type: String,
    trim: true,
    default: ''
  },
  ipAddress: {
    type: String,
    trim: true,
    default: '',
    index: true
  },
  userAgent: {
    type: String,
    trim: true,
    default: ''
  },
  action: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  targetType: {
    type: String,
    default: 'tenant'
  },
  targetId: {
    type: String,
    default: ''
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  occurredAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  autoIndex: false,
  autoCreate: false
});

PlatformAuditLogSchema.pre('validate', function () {
  const ctx = getPlatformAuditContext();
  if (!ctx) return;
  if (!this.ipAddress && ctx.ipAddress) {
    this.ipAddress = ctx.ipAddress;
  }
  if (!this.userAgent && ctx.userAgent) {
    this.userAgent = ctx.userAgent;
  }
  if (!this.actorFullName && ctx.actorFullName) {
    this.actorFullName = ctx.actorFullName;
  }
});

PlatformAuditLogSchema.index({ actorId: 1, occurredAt: -1 });
PlatformAuditLogSchema.index({ targetType: 1, targetId: 1 });
PlatformAuditLogSchema.index({ occurredAt: -1 });

module.exports = mongoose.model('PlatformAuditLog', PlatformAuditLogSchema);
