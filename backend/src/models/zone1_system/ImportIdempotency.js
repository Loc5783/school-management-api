const mongoose = require('mongoose');

const ImportIdempotencySchema = new mongoose.Schema({
  tenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant'
  },
  idempotencyKey: {
    type: String,
    required: true,
    trim: true
  },
  fingerprint: {
    type: String,
    required: true,
    trim: true
  },
  status: {
    type: String,
    enum: ['processing', 'completed', 'failed'],
    default: 'processing',
    index: true
  },
  lockToken: {
    type: String,
    trim: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  effectiveDate: {
    type: String,
    trim: true
  },
  classroomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Classroom'
  },
  response: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 86400 // Tự động xóa sau 24 giờ
  }
}, {
  timestamps: true
});

// Index hỗ trợ multi-tenant lookup & chống xung đột khóa giữa các trường (SaaS 1C)
ImportIdempotencySchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { name: 'tenantId_1_idempotencyKey_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
ImportIdempotencySchema.index(
  { idempotencyKey: 1 },
  { name: 'legacy_idempotencyKey_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
ImportIdempotencySchema.index({ tenantId: 1, createdAt: -1 });

module.exports = mongoose.model('ImportIdempotency', ImportIdempotencySchema);
