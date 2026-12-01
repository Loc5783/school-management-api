const mongoose = require('mongoose');

const PurchaseExpenseSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true, index: true },
    orderCode: { type: String, required: true },
    supplierName: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    paidAt: { type: Date, required: true },
    method: { type: String, enum: ['cash', 'bank_transfer'], required: true },
    transactionRef: { type: String, trim: true, maxlength: 120 },
    documentNumber: { type: String, required: true, trim: true, maxlength: 120 },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recordedByName: { type: String, required: true },
    idempotencyKey: { type: String, required: true, maxlength: 120 }
}, { timestamps: true });

PurchaseExpenseSchema.index({ orderId: 1, idempotencyKey: 1 }, { unique: true });
PurchaseExpenseSchema.index(
    { tenantId: 1, documentNumber: 1 },
    { name: 'tenantId_1_documentNumber_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
PurchaseExpenseSchema.index(
    { documentNumber: 1 },
    { name: 'legacy_documentNumber_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
PurchaseExpenseSchema.index(
    { tenantId: 1, transactionRef: 1 },
    { name: 'tenantId_1_transactionRef_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, transactionRef: { $type: 'string', $gt: '' } } }
);
PurchaseExpenseSchema.index(
    { transactionRef: 1 },
    { name: 'legacy_transactionRef_1_unique', unique: true, partialFilterExpression: { tenantId: null, transactionRef: { $type: 'string', $gt: '' } } }
);
PurchaseExpenseSchema.index({ tenantId: 1, paidAt: -1 });

module.exports = mongoose.model('PurchaseExpense', PurchaseExpenseSchema);
