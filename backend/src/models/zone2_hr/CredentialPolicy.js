const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true },
  key: { type: String, default: 'school', trim: true },
  schoolType: { type: String, trim: true, maxlength: 100, default: '' }
}, { timestamps: true, optimisticConcurrency: true });
schema.index(
  { tenantId: 1, key: 1 },
  { name: 'tenantId_1_key_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
schema.index(
  { key: 1 },
  { name: 'legacy_key_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
module.exports = mongoose.model('CredentialPolicy', schema);
