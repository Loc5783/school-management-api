const mongoose = require('mongoose');

// A pickup record is an operational handover log.  The picker details are a
// snapshot so later edits to a student's authorized-picker list cannot alter
// historical records.
const PickupRecordSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
  studentName: { type: String, required: true, trim: true },
  classroomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
  className: { type: String, required: true, trim: true },
  requesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requesterName: { type: String, required: true, trim: true },
  pickupDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
  expectedPickupTime: { type: String, trim: true, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: '' },
  picker: {
    pickerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    relationship: { type: String, trim: true, default: '' },
    identityCardLast4: { type: String, trim: true, maxlength: 4, default: '' },
    photoURL: { type: String, trim: true, maxlength: 1000, default: '' },
    vehicleType: { type: String, trim: true, maxlength: 80, default: '' },
    vehiclePlate: { type: String, trim: true, uppercase: true, maxlength: 20, default: '' }
  },
  authorizationMethod: {
    type: String,
    enum: ['registered', 'otp', 'parent_verified_adhoc'],
    default: 'registered'
  },
  parentVerification: {
    verified: { type: Boolean, default: false },
    method: { type: String, trim: true, maxlength: 40, default: '' },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedByName: { type: String, trim: true, maxlength: 120, default: '' }
  },
  otpChallengeId: { type: mongoose.Schema.Types.ObjectId, ref: 'PickupOtpChallenge', default: null },
  pickupCode: { type: String, trim: true, uppercase: true, maxlength: 32 },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['scheduled', 'confirmed', 'cancelled'], default: 'scheduled', index: true },
  confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  confirmedByName: { type: String, trim: true, default: '' },
  confirmedAt: { type: Date, default: null },
  confirmationNote: { type: String, trim: true, maxlength: 500, default: '' },
  photoCompared: { type: Boolean, default: false },
  vehicleCompared: { type: Boolean, default: false },
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, trim: true, maxlength: 500, default: '' }
}, { timestamps: true });

PickupRecordSchema.index({ studentId: 1, pickupDate: 1, status: 1 });
PickupRecordSchema.index({ classroomId: 1, pickupDate: 1, status: 1 });
PickupRecordSchema.index({ requesterId: 1, pickupDate: -1 });
// Multi-tenant compound unique index
PickupRecordSchema.index({ tenantId: 1, pickupCode: 1 }, {
  name: 'tenantId_1_pickupCode_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: { $type: 'objectId' }, pickupCode: { $type: 'string', $gt: '' } }
});
// Legacy unique index
PickupRecordSchema.index({ pickupCode: 1 }, {
  name: 'legacy_pickupCode_1_unique',
  unique: true,
  partialFilterExpression: { tenantId: null, pickupCode: { $type: 'string', $gt: '' } }
});

PickupRecordSchema.index({ tenantId: 1, studentId: 1, pickupDate: 1, status: 1 });
PickupRecordSchema.index({ tenantId: 1, classroomId: 1, pickupDate: 1, status: 1 });
PickupRecordSchema.index({ tenantId: 1, requesterId: 1, pickupDate: -1 });

module.exports = mongoose.model('PickupRecord', PickupRecordSchema);
