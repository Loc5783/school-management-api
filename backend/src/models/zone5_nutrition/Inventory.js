const mongoose = require('mongoose');

const InventorySchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        index: true
    },
    ingredientId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'IngredientMaster',
        required: true
    },
    ingredientName: {
        type: String,
        required: true
    },
    batchNumber: {
        type: String,
        required: true,
        trim: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 0,
        default: 0
    },
    unit: {
        type: String,
        required: true
    },
    costPerUnit: {
        type: Number,
        default: 0,
        min: 0
    },
    expiryDate: {
        type: Date,
        required: true
    },
    supplierId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Supplier'
    },
    supplierName: {
        type: String,
        default: ''
    },
    storageLocation: {
        type: String,
        default: 'Kho thực phẩm chung'
    },
    // Phân loại bảo quản theo quy định VSATTP bếp ăn mầm non (Đồ tươi / Đồ mát / Đông lạnh / Đồ khô)
    storageType: {
        type: String,
        enum: ['fresh', 'chilled', 'frozen', 'dry'],
        default: 'dry'
    },
    storageGroup: {
        type: String,
        trim: true,
        default: ''
    },
    importedAt: {
        type: Date,
        default: Date.now
    },
    manufactureDate: {
        type: Date,
        default: null
    },
    maxStorageDays: {
        type: Number,
        min: 1,
        max: 365,
        default: 7
    },
    mustDisposeDate: {
        type: Date,
        default: null
    },
    recommendedTemp: {
        type: String,
        trim: true,
        default: ''
    },
    // Lưu vết Biên bản tiêu hủy thực phẩm quá hạn / hư hỏng theo Luật ATTP 55/2010/QH12 & QĐ 1246/QĐ-BYT
    disposedAt: {
        type: Date,
        default: null
    },
    disposedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    disposedByName: {
        type: String,
        default: ''
    },
    disposalReasonCode: {
        type: String,
        default: ''
    },
    disposalMethod: {
        type: String,
        default: ''
    },
    disposalWitnessName: {
        type: String,
        default: ''
    },
    status: {
        type: String,
        enum: ['available', 'near_expiry', 'expired', 'depleted', 'disposed'],
        default: 'available'
    }
}, {
    timestamps: true
});

InventorySchema.index(
    { tenantId: 1, ingredientId: 1, batchNumber: 1 },
    { name: 'tenantId_1_ingredientId_1_batchNumber_1_unique', unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } }
);
InventorySchema.index(
    { ingredientId: 1, batchNumber: 1 },
    { name: 'legacy_ingredientId_1_batchNumber_1_unique', unique: true, partialFilterExpression: { tenantId: null } }
);
InventorySchema.index({ expiryDate: 1 });
InventorySchema.index({ status: 1 });

module.exports = mongoose.model('Inventory', InventorySchema);
