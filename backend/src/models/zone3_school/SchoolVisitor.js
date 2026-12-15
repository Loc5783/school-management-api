const mongoose = require('mongoose');

const SchoolVisitorSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  campusCode: { type: String, trim: true, uppercase: true, default: 'CS-CHINH', index: true },
  campus: { type: String, trim: true, default: 'Cơ sở chính' },
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, trim: true, maxlength: 20, default: '' },
  organization: { type: String, trim: true, maxlength: 160, default: '' },
  purpose: { type: String, required: true, trim: true, maxlength: 500 },
  hostName: { type: String, required: true, trim: true, maxlength: 120 },
  allowedArea: { type: String, trim: true, maxlength: 160, default: '' },
  identityLast4: { type: String, trim: true, maxlength: 4, default: '' },
  vehiclePlate: { type: String, trim: true, uppercase: true, maxlength: 20, default: '' },
  badgeNumber: { type: String, trim: true, uppercase: true, maxlength: 30, default: '' },
  visitDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  checkInAt: { type: Date, required: true, default: Date.now },
  checkOutAt: { type: Date, default: null },
  status: { type: String, enum: ['inside', 'checked_out', 'denied'], default: 'inside', index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  clientEventId: { type: String, trim: true, maxlength: 100 },
  // NOTE: Fingerprint V2 có dạng "v2:<64-char-sha256>" (67 ký tự) nên cần maxlength >= 128 để không gây ValidationError 500
  payloadFingerprint: { type: String, trim: true, maxlength: 128 },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recordedByName: { type: String, required: true, trim: true },
  checkedOutBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  checkedOutByName: { type: String, trim: true, default: '' }
}, { timestamps: true });

SchoolVisitorSchema.index({ visitDate: 1, status: 1, checkInAt: -1 });
// Multi-tenant clientEventId unique index (chỉ đánh chỉ mục khi clientEventId có giá trị chuỗi khác rỗng)
SchoolVisitorSchema.index({ tenantId: 1, clientEventId: 1 }, {
  name: 'tenantId_1_clientEventId_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: { $type: 'objectId' }, clientEventId: { $type: 'string', $gt: '' } }
});
// Legacy unique index
SchoolVisitorSchema.index({ clientEventId: 1 }, {
  name: 'legacy_clientEventId_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: null, clientEventId: { $type: 'string', $gt: '' } }
});

SchoolVisitorSchema.index({ tenantId: 1, visitDate: 1, status: 1, checkInAt: -1 });
module.exports = mongoose.model('SchoolVisitor', SchoolVisitorSchema);
