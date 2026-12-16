'use strict';
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');

/**
 * @fileoverview Controller Chuỗi Cung ứng Đầu vào Bếp Bán trú (`UC-09` — Đi chợ theo ngày & Trữ đông):
 * - `GET /api/nutrition/procurement/daily-plan`: Tính bảng dự trù mua nguyên liệu theo ngày (bóc tách Đồ tươi vào Bếp vs Đồ lạnh/Khô vào Kho).
 * - `POST /api/nutrition/procurement/receive-batch`: Nghiệm thu nhận hàng 1 chạm từ NCC (kiểm tra VSATTP, nhập lô, xuất thẳng Đồ tươi dùng ngay vào Bếp, cất Kho Lạnh/Khô và sinh `PurchaseOrder` cho Kế toán).
 */

const {
    calculateDailyProcurementPlan,
    receiveDailyProcurementBatch
} = require('../services/kitchenSupplyChainService');
const {
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');
const { getWorkDate, isValidWorkDate } = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');

/**
 * Trích xuất ngữ cảnh `tenantId` đã xác thực từ `req` (hỗ trợ đồng thời chế độ SaaS Multi-Tenant và Legacy).
 *
 * @param {import('express').Request} req
 * @returns {{ tenantId: string|null, tenantFilter: Object, isValid: boolean }}
 */
const resolveVerifiedTenantContext = (req) => {
    const rawTenantId = req.tenantId || req.tenant?._id || req.user?.tenantId || null;
    if (!rawTenantId) {
        return { tenantId: null, tenantFilter: { tenantId: null }, isValid: true };
    }
    if (!isValidObjectId(rawTenantId)) {
        return { tenantId: null, tenantFilter: null, isValid: false };
    }
    return {
        tenantId: rawTenantId,
        tenantFilter: { tenantId: rawTenantId },
        isValid: true
    };
};

/**
 * Tạo mã lô nhập kho chuẩn truy xuất nguồn gốc Bước 1 Kiểm thực 3 bước (`LO-YYYYMMDD-XXXX-RRRR`).
 *
 * @param {string} ingredientId
 * @returns {string}
 */
const createSupplyBatchNumber = (ingredientId) => {
    const dateCompact = getWorkDate().replaceAll('-', '');
    const idTail = String(ingredientId || '0000').slice(-4).toUpperCase();
    const randSuffix = String(Math.floor(1000 + Math.random() * 9000));
    return `LO-${dateCompact}-${idTail}-${randSuffix}`;
};

/**
 * Lấy bảng dự trù mua nguyên liệu theo ngày (`GET /api/nutrition/procurement/daily-plan?date=YYYY-MM-DD`).
 */
const getDailyProcurementPlanController = async (req, res) => {
    try {
        const ctx = resolveVerifiedTenantContext(req);
        if (!ctx.isValid) {
            return res.status(403).json({ message: 'Ngữ cảnh trường học không hợp lệ' });
        }

        const dateKey = String(req.query.date || getWorkDate()).trim();
        if (!isValidWorkDate(dateKey)) {
            return res.status(400).json({ message: 'Ngày lập kế hoạch đi chợ không hợp lệ (định dạng chuẩn YYYY-MM-DD)' });
        }

        const scopedClassIds = await getScopedClassroomIds(req, ctx.tenantFilter, { activeOnly: true });
        const plan = await calculateDailyProcurementPlan({
            dateKey,
            tenantId: ctx.tenantId,
            classroomIds: scopedClassIds
        });

        return res.json({
            success: true,
            data: plan
        });
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) {
            logUnexpectedControllerError('Lỗi getDailyProcurementPlanController:', err);
        }
        return res.status(err.statusCode || 500).json({
            message: err.message || 'Không thể tính toán bảng dự trù mua nguyên liệu theo ngày',
            ...(err.code ? { code: err.code } : {})
        });
    }
};

/**
 * Nghiệm thu nhận hàng thực phẩm 1 chạm theo ngày (`POST /api/nutrition/procurement/receive-batch`).
 */
const receiveDailyProcurementBatchController = async (req, res) => {
    try {
        const ctx = resolveVerifiedTenantContext(req);
        if (!ctx.isValid) {
            return res.status(403).json({ message: 'Ngữ cảnh trường học không hợp lệ' });
        }

        const campusInfo = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        const result = await receiveDailyProcurementBatch({
            payload: req.body || {},
            actorUser: req.user,
            tenantFilter: ctx.tenantFilter,
            tenantId: ctx.tenantId,
            createBatchNumber: createSupplyBatchNumber,
            campusInfo
        });

        const step1Summary = result.syncedStep1Meals?.length
            ? ' Đã tự động ghi Sổ Kiểm thực Bước 1 (Mẫu số 1 - QĐ 1246/QĐ-BYT).'
            : '';
        const poSummary = result.purchaseOrders?.length
            ? ` Đã đồng bộ ${result.purchaseOrders.length} đơn mua thực phẩm sang Sổ chi Kế toán.`
            : '';
        const expirySummary = result.expiryWarnings?.length
            ? ` Lưu ý hạn dùng: ${result.expiryWarnings.map((w) => w.message).join(' ')}`
            : '';

        return res.status(201).json({
            success: true,
            message: `Đã nghiệm thu ${result.importedCount} mặt hàng (${result.directKitchenUsedCount} đồ tươi đưa thẳng vào Bếp, ${result.warehouseStoredCount} lô lưu Kho Lạnh/Khô).${step1Summary}${poSummary}${expirySummary}`,
            data: result
        });
    } catch (err) {
        if (!err.statusCode || err.statusCode >= 500) {
            logUnexpectedControllerError('Lỗi receiveDailyProcurementBatchController:', err);
        }
        return res.status(err.statusCode || 400).json({
            message: err.message || 'Không thể nghiệm thu lô nguyên liệu thực phẩm',
            ...(err.code ? { code: err.code } : {})
        });
    }
};

module.exports = {
    getDailyProcurementPlanController,
    receiveDailyProcurementBatchController
};

