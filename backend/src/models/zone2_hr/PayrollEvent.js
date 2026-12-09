const mongoose = require('mongoose');
const { sanitizeAuditValue, safeReason, stampActor } = require('../../services/hrAuditSafetyService');

const PayrollEventSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
  payrollId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payroll', required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actorName: { type: String, required: true, trim: true },
  actorRole: { type: String, default: '' },
  action: { type: String, enum: ['generated', 'adjusted', 'reviewed', 'confirmed', 'paid', 'reopened'], required: true },
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  reason: { type: String, trim: true, maxlength: 1000, default: '' }
}, { timestamps: true });

PayrollEventSchema.index({ tenantId: 1, createdAt: -1 });
PayrollEventSchema.index({ payrollId: 1, createdAt: -1 });
PayrollEventSchema.pre('validate', async function () {
  await stampActor(this, this.actorId);
  this.before = sanitizeAuditValue(this.before); this.after = sanitizeAuditValue(this.after);
  if (this.reason) this.reason = safeReason(this.reason);
});
module.exports = mongoose.model('PayrollEvent', PayrollEventSchema);
