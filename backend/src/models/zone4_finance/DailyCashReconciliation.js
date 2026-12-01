const mongoose = require('mongoose');

const amounts = {
    cashIn: { type: Number, required: true, min: 0 },
    cashOut: { type: Number, required: true, min: 0 },
    bankIn: { type: Number, required: true, min: 0 },
    bankOut: { type: Number, required: true, min: 0 },
    walletIn: { type: Number, required: true, min: 0 },
    walletOut: { type: Number, required: true, min: 0 }
};

const DailyCashReconciliationSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    workDate: { type: String, required: true },
    actual: { type: new mongoose.Schema(amounts, { _id: false }), required: true },
    bookSnapshot: { type: new mongoose.Schema(amounts, { _id: false }), required: true },
    sourceSignature: { type: String, required: true },
    evidenceReference: { type: String, required: true, trim: true, maxlength: 120 },
    note: { type: String, trim: true, maxlength: 1000, default: '' },
    revision: { type: Number, required: true, default: 1 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recordedByName: { type: String, required: true },
    history: [{
        revision: Number,
        actual: new mongoose.Schema(amounts, { _id: false }),
        bookSnapshot: new mongoose.Schema(amounts, { _id: false }),
        sourceSignature: String,
        evidenceReference: String,
        note: String,
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        changedByName: String,
        changedAt: { type: Date, default: Date.now },
        changeReason: String
    }]
}, { timestamps: true });

DailyCashReconciliationSchema.index(
    { tenantId: 1, workDate: 1 },
    { name: 'tenantId_1_workDate_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
DailyCashReconciliationSchema.index(
    { workDate: 1 },
    { name: 'legacy_workDate_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);

module.exports = mongoose.model('DailyCashReconciliation', DailyCashReconciliationSchema);
