const mongoose = require('mongoose');

const OperatingExpenseSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    category: { type: String, enum: ['utilities', 'rent', 'maintenance', 'services', 'other'], required: true },
    payee: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    amount: { type: Number, required: true, min: 1 },
    paidAt: { type: Date, required: true },
    method: { type: String, enum: ['cash', 'bank_transfer'], required: true },
    transactionRef: { type: String, trim: true, maxlength: 120 },
    documentNumber: { type: String, required: true, trim: true, maxlength: 120 },
    approvalReference: { type: String, required: true, trim: true, maxlength: 120 },
    approvalRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'OperatingExpenseRequest' },
    note: { type: String, trim: true, maxlength: 500 },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 120 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recordedByName: { type: String, required: true }
}, { timestamps: true });

OperatingExpenseSchema.index({ tenantId: 1, paidAt: -1 });
OperatingExpenseSchema.index(
    { tenantId: 1, documentNumber: 1 },
    { name: 'tenantId_1_documentNumber_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
OperatingExpenseSchema.index(
    { documentNumber: 1 },
    { name: 'legacy_documentNumber_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
OperatingExpenseSchema.index(
    { tenantId: 1, idempotencyKey: 1 },
    { name: 'tenantId_1_idempotencyKey_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
OperatingExpenseSchema.index(
    { idempotencyKey: 1 },
    { name: 'legacy_idempotencyKey_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
OperatingExpenseSchema.index(
    { tenantId: 1, transactionRef: 1 },
    { name: 'tenantId_1_transactionRef_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, transactionRef: { $type: 'string', $gt: '' } } }
);
OperatingExpenseSchema.index(
    { transactionRef: 1 },
    { name: 'legacy_transactionRef_1_unique', unique: true, partialFilterExpression: { tenantId: null, transactionRef: { $type: 'string', $gt: '' } } }
);
OperatingExpenseSchema.index({ approvalRequestId: 1 }, { unique: true, partialFilterExpression: { approvalRequestId: { $type: 'objectId' } } });

module.exports = mongoose.model('OperatingExpense', OperatingExpenseSchema);
