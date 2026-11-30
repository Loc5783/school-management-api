const mongoose = require('mongoose');
const { DEPARTMENT_ENUM, normalizeDepartmentCode } = require('../../constants/preschoolEnums');

const DepartmentSchema = new mongoose.Schema({
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant'
    },
    code: {
        type: String,
        required: true,
        uppercase: true,
        trim: true
    },
    categoryCode: {
        type: String,
        trim: true,
        enum: DEPARTMENT_ENUM,
        set: (v) => normalizeDepartmentCode(v),
        default: ''
    },
    name: {
        type: String,
        required: true,
        trim: true
    },
    description: {
        type: String,
        default: ''
    },
    managerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    managerName: {
        type: String,
        default: ''
    },
    status: {
        type: String,
        enum: ['active', 'inactive'],
        default: 'active'
    }
}, {
    timestamps: true
});

DepartmentSchema.pre('validate', function () {
    if (!this.categoryCode) {
        this.categoryCode = normalizeDepartmentCode(this.name || this.code);
    }
});

DepartmentSchema.index({ tenantId: 1, code: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: { $type: 'objectId' } }
});
DepartmentSchema.index({ code: 1 }, {
    unique: true,
    partialFilterExpression: { tenantId: null }
});
DepartmentSchema.index({ status: 1 });

module.exports = mongoose.model('Department', DepartmentSchema);
