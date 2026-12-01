const mongoose = require('mongoose');

const OperatingExpenseRequestSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    category: { type: String, enum: ['utilities', 'rent', 'maintenance', 'services', 'other'], required: true },
    payee: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'paid'], default: 'pending', required: true },
    requestKey: { type: String, required: true, trim: true, maxlength: 120 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    requestedByName: { type: String, required: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedByName: String,
    reviewedAt: Date,
    reviewNote: { type: String, trim: true, maxlength: 500 },
    expenseId: { type: mongoose.Schema.Types.ObjectId, ref: 'OperatingExpense' },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    paidByName: String,
    paidAt: Date,
    paymentKey: { type: String, trim: true, maxlength: 120 }
}, { timestamps: true });

OperatingExpenseRequestSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
OperatingExpenseRequestSchema.index(
    { tenantId: 1, requestKey: 1 },
    { name: 'tenantId_1_requestKey_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
OperatingExpenseRequestSchema.index(
    { requestKey: 1 },
    { name: 'legacy_requestKey_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('OperatingExpenseRequest', OperatingExpenseRequestSchema);
