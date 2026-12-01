const mongoose = require('mongoose');

const PurchaseOrderSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    orderCode: {
        type: String,
        required: true,
        trim: true,
        uppercase: true
    },
    requestId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProcurementRequest',
        required: true
        // unique: true được khai báo ở index bên dưới
    },
    supplierId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Supplier',
        default: null
    },
    supplierName: {
        type: String,
        required: true
    },
    orderDate: {
        type: Date,
        default: Date.now
    },
    expectedDelivery: {
        type: Date
    },
    items: [{
        itemId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ItemMaster'
        },
        itemName: {
            type: String,
            trim: true
        },
        quantity: {
            type: Number,
            required: true,
            min: 1
        },
        unitPrice: {
            type: Number,
            required: true,
            min: 0
        },
        totalPrice: {
            type: Number,
            required: true,
            min: 0
        },
        note: {
            type: String,
            trim: true
        }
    }],
    totalAmount: {
        type: Number,
        required: true,
        min: 0
    },
    paidAmount: { type: Number, default: 0, min: 0 },
    status: {
        type: String,
        enum: ['pending', 'ordered', 'delivered', 'cancelled'],
        default: 'pending'
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    note: {
        type: String,
        trim: true
    }
}, {
    timestamps: true
});

// ==============================
// INDEXES
// ==============================
// Đảm bảo mỗi đề xuất chỉ tạo được 1 đơn hàng
PurchaseOrderSchema.index(
    { tenantId: 1, requestId: 1 },
    {
        name: 'tenantId_1_requestId_1_active_unique',
        unique: true,
        partialFilterExpression: { tenantId: { $type: 'objectId' }, status: { $in: ['pending', 'ordered', 'delivered'] } }
    }
);
PurchaseOrderSchema.index(
    { requestId: 1 },
    {
        name: 'legacy_requestId_1_active_unique',
        unique: true,
        partialFilterExpression: { tenantId: null, status: { $in: ['pending', 'ordered', 'delivered'] } }
    }
);

// Tối ưu truy vấn theo nhà cung cấp và trạng thái
PurchaseOrderSchema.index({ supplierId: 1 });
PurchaseOrderSchema.index({ status: 1 });
PurchaseOrderSchema.index({ orderDate: -1 }); // sắp xếp mới nhất trước

// Multi-tenant orderCode unique
PurchaseOrderSchema.index({ tenantId: 1, orderCode: 1 }, { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } });
PurchaseOrderSchema.index({ orderCode: 1 }, { unique: true, partialFilterExpression: { tenantId: null } });

module.exports = mongoose.model('PurchaseOrder', PurchaseOrderSchema);
