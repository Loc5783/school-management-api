const mongoose = require('mongoose');

const SecurityIncidentSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  campusCode: { type: String, trim: true, uppercase: true, default: 'CS-CHINH', index: true },
  campus: { type: String, trim: true, default: 'Cơ sở chính' },
  incidentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  category: { type: String, enum: ['unauthorized_person', 'invalid_picker', 'child_safety', 'accident', 'lost_property', 'equipment', 'fire', 'traffic', 'other'], required: true },
  severity: { type: String, enum: ['normal', 'serious', 'emergency'], default: 'normal', index: true },
  location: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  actionTaken: { type: String, trim: true, maxlength: 1000, default: '' },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', default: null },
  studentName: { type: String, trim: true, default: '' },
  occurredAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['open', 'in_progress', 'handed_over', 'closed'], default: 'open', index: true },
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reportedByName: { type: String, required: true, trim: true },
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  resolvedByName: { type: String, trim: true, default: '' },
  resolvedAt: { type: Date, default: null },
  acknowledgedAt: { type: Date, default: null },
  acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  acknowledgedByName: { type: String, trim: true, default: '' },
  nextReminderAt: { type: Date, default: null },
  reminderCount: { type: Number, min: 0, default: 0 },
  resolutionNote: { type: String, trim: true, maxlength: 1000, default: '' },
  managementNotes: [{
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true, trim: true },
    authorRole: { type: String, required: true, trim: true },
    note: { type: String, required: true, trim: true, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now }
  }],
  clientEventId: { type: String, trim: true, maxlength: 100 },
  // NOTE: Fingerprint V2 có dạng "v2:<64-char-sha256>" (67 ký tự) nên cần maxlength >= 128 để không gây ValidationError 500
  payloadFingerprint: { type: String, trim: true, maxlength: 128 }
}, { timestamps: true });

SecurityIncidentSchema.index({ status: 1, severity: 1, createdAt: -1 });
// Multi-tenant clientEventId unique index
SecurityIncidentSchema.index({ tenantId: 1, clientEventId: 1 }, {
  name: 'tenantId_1_clientEventId_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: { $type: 'objectId' }, clientEventId: { $type: 'string', $gt: '' } }
});
// Legacy unique index
SecurityIncidentSchema.index({ clientEventId: 1 }, {
  name: 'legacy_clientEventId_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: null, clientEventId: { $type: 'string', $gt: '' } }
});

SecurityIncidentSchema.index({ tenantId: 1, status: 1, severity: 1, createdAt: -1 });
module.exports = mongoose.model('SecurityIncident', SecurityIncidentSchema);
