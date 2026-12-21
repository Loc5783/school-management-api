const mongoose = require('mongoose');
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const ItemMaster = require('../models/zone6_procurement/ItemMaster');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const Asset = require('../models/zone6_procurement/Asset');
const PurchaseExpense = require('../models/zone4_finance/PurchaseExpense');
const SupplierDelivery = require('../models/zone3_school/SupplierDelivery');
const Supplier = require('../models/zone5_nutrition/Supplier'); // dùng chung từ Zone 5
const User = require('../models/zone1_system/User');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const Notification = require('../models/zone1_system/Notification');
const Classroom = require('../models/zone3_school/Classroom');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess
} = require('../services/campusScopeService');
const { lockOpenPeriod } = require('../services/accountingPeriodService');
const { hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');
const {
    isVicePrincipal,
    VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE
} = require('../middlewares/subRoleAccessMiddleware');
const { isValidObjectId } = require('../utils/idValidation');
const { sendControllerError } = require('../utils/controllerError');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { getWorkDate, DEFAULT_SCHOOL_TIMEZONE } = require('../utils/dateHelpers');

/**
 * Trích xuất mã kỳ kế toán `YYYY-MM` từ mốc ngày phát sinh tài chính của tài sản (mua sắm, bảo trì, thanh lý).
 *
 * @param {Date|string|null|undefined} dateValue
 * @returns {string} Chuỗi `YYYY-MM` hoặc `''` nếu không có ngày hợp lệ.
 */
const resolveAccountingMonthFromDate = (dateValue) => {
    if (!dateValue) return '';
    const parsed = dateValue instanceof Date ? dateValue : new Date(dateValue);
    if (Number.isNaN(parsed.getTime())) return '';
    const workDate = getWorkDate(parsed, DEFAULT_SCHOOL_TIMEZONE);
    const ym = String(workDate || '').slice(0, 7);
    return /^\d{4}-\d{2}$/.test(ym) ? ym : '';
};

const startOfToday = () => {
    const value = new Date();
    value.setHours(0, 0, 0, 0);
    return value;
};

const parseExpectedDelivery = (value) => {
    if (!value) return { error: 'Vui lòng chọn ngày dự kiến giao' };
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return { error: 'Ngày dự kiến giao không hợp lệ' };
    const today = startOfToday();
    const latest = new Date(today);
    latest.setFullYear(latest.getFullYear() + 2);
    if (date < today) return { error: 'Ngày dự kiến giao không được trước ngày hiện tại' };
    if (date > latest) return { error: 'Ngày dự kiến giao không được vượt quá 2 năm' };
    return { date };
};

const ITEM_EDITABLE_FIELDS = ['code', 'name', 'category', 'unit', 'defaultUnitPrice', 'referencePrice', 'description', 'status'];
const ASSET_EDITABLE_FIELDS = [
    'itemId', 'assetCode', 'name', 'category', 'qrCode', 'serialNumber',
    'originalCost', 'residualValue', 'purchaseDate', 'purchaseValue', 'currentValue',
    'purchaseOrderId', 'classroomId', 'location', 'assignedTo', 'status', 'warrantyExpiry', 'note'
];
const MAINTENANCE_FIELDS = ['maintenanceDate', 'description', 'cost', 'contractor', 'nextMaintenanceDate', 'note'];
const pickAllowed = (body = {}, keys = []) => Object.fromEntries(keys.filter((k) => Object.hasOwn(body || {}, k)).map((k) => [k, body[k]]));

// ==============================
// 1. Quản lý mặt hàng (Item Master)
// ==============================
const normalizeItemPricePayload = (allowed) => {
    if (allowed.defaultUnitPrice == null && allowed.referencePrice != null) {
        allowed.defaultUnitPrice = allowed.referencePrice;
    }
    delete allowed.referencePrice;
    if (allowed.defaultUnitPrice != null) {
        const numericPrice = Number(allowed.defaultUnitPrice);
        if (!Number.isFinite(numericPrice) || numericPrice < 0) {
            const err = new Error('Đơn giá tham khảo phải là số không âm');
            err.statusCode = 422;
            throw err;
        }
        allowed.defaultUnitPrice = numericPrice;
    }
};

const createItem = async (req, res) => {
    try {
        const tenantId = req.tenantId || req.user?.tenantId;
        const allowed = pickAllowed(req.body, ITEM_EDITABLE_FIELDS);
        normalizeItemPricePayload(allowed);
        const item = new ItemMaster({ ...allowed, ...(tenantId ? { tenantId } : {}) });
        await item.save();
        res.status(201).json({ message: 'Tạo mặt hàng thành công', data: item });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể tạo mặt hàng');
    }
};

const getItems = async (req, res) => {
    try {
        const { category, status } = req.query;
        const filter = {};
        if (category && typeof category === 'string') filter.category = category;
        if (status && typeof status === 'string') filter.status = status;
        const tenantFilter = buildTenantFilter(req);
        const items = await ItemMaster.find({ ...filter, ...tenantFilter }).sort({ name: 1 });
        res.json({ message: 'Lấy danh sách mặt hàng thành công', data: items });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể lấy danh sách mặt hàng');
    }
};

const updateItem = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID mặt hàng không hợp lệ' });
        const allowed = pickAllowed(req.body, ITEM_EDITABLE_FIELDS);
        normalizeItemPricePayload(allowed);
        const tenantFilter = buildTenantFilter(req);
        const item = await ItemMaster.findOneAndUpdate({ _id: req.params.id, ...tenantFilter }, { $set: allowed }, { returnDocument: 'after', runValidators: true });
        if (!item) return res.status(404).json({ message: 'Không tìm thấy mặt hàng' });
        res.json({ message: 'Cập nhật mặt hàng thành công', data: item });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể cập nhật mặt hàng');
    }
};

const deleteItem = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID mặt hàng không hợp lệ' });
        const tenantFilter = buildTenantFilter(req);
        const currentItem = await ItemMaster.findOne({ _id: req.params.id, ...tenantFilter });
        if (!currentItem) return res.status(404).json({ message: 'Không tìm thấy mặt hàng' });

        const [inReq, inPo, inAsset] = await Promise.all([
            ProcurementRequest.exists({ 'items.itemId': currentItem._id, ...tenantFilter }),
            PurchaseOrder.exists({ 'items.itemId': currentItem._id, ...tenantFilter }),
            Asset.exists({ itemId: currentItem._id, ...tenantFilter })
        ]);

        if (inReq || inPo || inAsset) {
            currentItem.status = 'inactive';
            await currentItem.save();
            return res.json({
                action: 'deactivated',
                message: 'Mặt hàng đã phát sinh đề xuất, đơn đặt hàng hoặc tài sản nên được chuyển sang ngừng sử dụng để bảo toàn lịch sử.',
                data: currentItem
            });
        }

        await currentItem.deleteOne();
        res.json({ action: 'deleted', message: 'Xóa mặt hàng thành công' });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể xóa mặt hàng');
    }
};

// ==============================
// 2. Đề xuất mua sắm
// ==============================
const createProcurementRequest = async (req, res) => {
    try {
        const { items, category, requesterDepartment, department, urgency, reason, attachment } = req.body || {};
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'Đề xuất mua sắm phải có ít nhất một hạng mục' });
        }
        let totalEstimatedCost = 0;
        const processedItems = items.map((item, idx) => {
            const qty = Number(item?.quantity);
            const estPrice = Number(item?.estimatedPrice ?? 0);
            const itemName = String(item?.itemName || '').trim();
            if (!itemName || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(estPrice) || estPrice < 0) {
                const invalidErr = new Error(`Hạng mục thứ ${idx + 1} cần có tên, số lượng > 0 và đơn giá dự kiến không âm`);
                invalidErr.statusCode = 422;
                throw invalidErr;
            }
            const cleanItemId = item?.itemId && isValidObjectId(item.itemId) ? item.itemId : undefined;
            const total = estPrice * qty;
            totalEstimatedCost += total;
            return {
                ...(cleanItemId ? { itemId: cleanItemId } : {}),
                itemName,
                unit: String(item?.unit || 'cái').trim(),
                quantity: qty,
                estimatedPrice: estPrice,
                totalEstimated: total,
                note: String(item?.note || '').trim().slice(0, 300)
            };
        });

        const tenantFilter = buildTenantFilter(req);
        let writeCampus;
        if (req.body?.classroomId) {
            if (!isValidObjectId(req.body.classroomId)) {
                return res.status(400).json({ message: 'ID lớp học gắn với đề xuất không hợp lệ' });
            }
            const targetClassroom = await Classroom.findOne({ _id: req.body.classroomId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (!targetClassroom) {
                return res.status(404).json({ message: 'Không tìm thấy lớp học gắn với đề xuất' });
            }
            writeCampus = assertCampusWriteAccess(req, targetClassroom.campusCode || targetClassroom.campus);
        } else {
            writeCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        }
        const requestedItemIds = [...new Set(items.map((it) => it?.itemId).filter(Boolean).map(String))];
        if (requestedItemIds.length > 0) {
            if (requestedItemIds.some((idVal) => !isValidObjectId(idVal))) {
                return res.status(422).json({ message: 'Mã danh mục vật tư trong đề xuất không hợp lệ' });
            }
            const validCount = await ItemMaster.countDocuments({ _id: { $in: requestedItemIds }, ...tenantFilter });
            if (validCount !== requestedItemIds.length) {
                return res.status(422).json({ message: 'Danh mục vật tư được chọn không tồn tại trong phạm vi trường' });
            }
        }

        const tenantId = req.tenantId || req.user?.tenantId;
        const requesterName = req.user.profile?.fullName || req.user.username || 'Quản trị viên';
        const request = new ProcurementRequest({
            ...(tenantId ? { tenantId } : {}),
            campusCode: writeCampus.code,
            campus: writeCampus.name,
            ...(category ? { category: String(category).trim() } : {}),
            ...(requesterDepartment || department ? { requesterDepartment: String(requesterDepartment || department).trim().slice(0, 120) } : {}),
            ...(urgency ? { urgency } : {}),
            ...(reason ? { reason: String(reason).trim().slice(0, 1000) } : {}),
            ...(attachment ? { attachment: String(attachment).trim().slice(0, 1000) } : {}),
            status: 'pending',
            items: processedItems,
            totalEstimatedCost,
            requesterId: req.user._id,
            requesterName
        });
        await request.save();

        // Thông báo liên phòng ban: Có đề xuất mua sắm mới -> báo Ban Giám hiệu & Quản trị trường xem xét phê duyệt
        try {
            const managers = await User.find({
                ...tenantFilter,
                role: { $in: ['admin', 'principal'] },
                status: 'active',
                _id: { $ne: req.user._id }
            }).select('_id').lean();
            if (managers.length > 0) {
                const summaryItems = processedItems.map((it) => `${it.itemName} (x${it.quantity})`).slice(0, 3).join(', ');
                await Notification.insertMany(
                    managers.map((mgr) => ({
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: mgr._id,
                        title: `Đề xuất mua sắm mới từ ${requesterName}`,
                        message: `${requesterName} gửi đề xuất mua sắm (${summaryItems}) dự kiến ${Number(totalEstimatedCost || 0).toLocaleString('vi-VN')}đ.`,
                        type: 'system',
                        link: '/facilities',
                        createdBy: req.user._id,
                        metadata: { procurementRequestId: request._id, totalEstimatedCost }
                    }))
                );
            }
        } catch (notifErr) {
            logUnexpectedControllerError('Không thể gửi thông báo đề xuất mua sắm mới tới BGH:', notifErr.message);
        }

        res.status(201).json({ message: 'Tạo đề xuất mua sắm thành công', data: request });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể tạo đề xuất mua sắm lúc này');
    }
};

const getProcurementRequests = async (req, res) => {
    try {
        const { status, urgency } = req.query;
        const filter = {};
        // Tổng phụ trách có quyền đọc toàn trường nên không bó hẹp vào requesterId cá nhân
        if (req.user.role === 'chef') {
            filter.requesterId = req.user._id;
        } else if (req.user.role === 'teacher' && !(await hasSchoolWideReadAccessAsync(req.user, req))) {
            filter.requesterId = req.user._id;
        }
        if (typeof status === 'string' && status.trim()) filter.status = status.trim();
        if (typeof urgency === 'string' && urgency.trim()) filter.urgency = urgency.trim();
        const tenantFilter = buildTenantFilter(req);
        const targetCampus = resolveEffectiveReadCampus(req);
        const finalQuery = mergeFilterWithCampus(
            { ...filter, ...tenantFilter },
            buildCampusMongoCondition(targetCampus)
        );
        const requests = await ProcurementRequest.find(finalQuery).sort({ createdAt: -1 }).lean();
        res.json({ message: 'Lấy danh sách đề xuất thành công', data: requests });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Không thể tải danh sách đề xuất mua sắm' });
    }
};

// Duyệt đề xuất (Level 1 hoặc Level 2; Admin & Hiệu trưởng có thẩm quyền duyệt trọn quy trình; Phó Hiệu trưởng chỉ duyệt Cấp 1 chuyên môn)
const approveProcurementRequest = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID đề xuất mua sắm không hợp lệ' });
        const { level, status, rejectionReason, approvalNote, reviewNote } = req.body || {}; // level: 1 hoặc 2

        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const currentRequest = await ProcurementRequest.findOne({ _id: id, ...tenantFilter });
        if (!currentRequest) return res.status(404).json({ message: 'Không tìm thấy đề xuất' });
        assertCampusWriteAccess(req, currentRequest.campusCode || currentRequest.campus);

        const currentStatus = currentRequest.status;
        if (!['pending', 'approved_l1'].includes(currentStatus)) {
            return res.status(409).json({ message: 'Đề xuất này đã được xử lý, không thể duyệt hoặc từ chối lại' });
        }

        const vicePrincipalActor = await isVicePrincipal(req);
        const approverName = req.user.profile?.fullName || req.user.username || 'Quản trị viên';
        const cleanApprovalNote = String(approvalNote ?? reviewNote ?? '').trim().slice(0, 500);
        const updateFields = {};

        if (status === 'rejected') {
            // Nếu đơn đã qua Cấp 1 và đang chờ duyệt ngân sách Cấp 2, Phó Hiệu trưởng không được can thiệp bước tài chính Cấp 2
            if (vicePrincipalActor && currentStatus === 'approved_l1') {
                return res.status(403).json({ success: false, message: VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE });
            }
            if (!String(rejectionReason || '').trim()) return res.status(422).json({ message: 'Vui lòng nhập lý do từ chối' });
            updateFields.status = 'rejected';
            updateFields.rejectionReason = String(rejectionReason).trim().slice(0, 500);
        } else {
            // Ép kiểu số nếu client gửi chuỗi "1"/"2"; Phó Hiệu trưởng mặc định chỉ duyệt Cấp 1 (nếu gửi ép level=2 hoặc đơn đã ở approved_l1 -> chặn 403)
            const parsedLevel = (level !== undefined && level !== null && level !== '')
                ? Number(level)
                : (currentStatus === 'approved_l1'
                    ? 2
                    : (vicePrincipalActor ? 1 : (['admin', 'principal'].includes(req.user.role) ? 2 : 1)));

            if (vicePrincipalActor && (parsedLevel === 2 || currentStatus === 'approved_l1')) {
                return res.status(403).json({ success: false, message: VICE_PRINCIPAL_FINANCE_FORBIDDEN_MESSAGE });
            }

            if (parsedLevel === 1) {
                if (currentStatus !== 'pending') {
                    return res.status(409).json({ message: 'Đề xuất đã qua phê duyệt cấp 1 trước đó' });
                }
                updateFields.approverLevel1 = req.user._id;
                updateFields.approverLevel1Name = approverName;
                updateFields.approverLevel1At = new Date();
                updateFields.status = 'approved_l1';
                if (cleanApprovalNote) updateFields.approvalNote = cleanApprovalNote;
            } else if (parsedLevel === 2) {
                const now = new Date();
                // Nếu Admin/Hiệu trưởng duyệt thẳng lên cấp 2 từ trạng thái chờ duyệt, đồng bộ cả thông tin cấp 1 để đủ hồ sơ lập đơn hàng
                if (!currentRequest.approverLevel1) {
                    updateFields.approverLevel1 = req.user._id;
                    updateFields.approverLevel1Name = approverName;
                    updateFields.approverLevel1At = now;
                }
                updateFields.approverLevel2 = req.user._id;
                updateFields.approverLevel2Name = approverName;
                updateFields.approverLevel2At = now;
                updateFields.status = 'approved_l2';
                if (cleanApprovalNote) updateFields.approvalNote = cleanApprovalNote;
            } else {
                return res.status(400).json({ message: 'Cấp phê duyệt không hợp lệ (chỉ nhận cấp 1 hoặc 2)' });
            }
        }

        // Cập nhật nguyên tử theo `{ _id, ...tenantFilter, status: currentStatus }` chống duyệt trùng 2 tab đồng thời
        const request = await ProcurementRequest.findOneAndUpdate(
            { _id: id, ...tenantFilter, status: currentStatus },
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        );
        if (!request) {
            return res.status(409).json({ message: 'Trạng thái đề xuất vừa thay đổi bởi người khác, vui lòng tải lại danh sách' });
        }

        const approvedMessage = cleanApprovalNote
            ? `Đề xuất "${request.reason}" đã được ${approverName} phê duyệt. Ghi chú: ${cleanApprovalNote}`
            : `Đề xuất "${request.reason}" của bạn đã được ${approverName} phê duyệt${request.status === 'approved_l2' ? ' và chuyển sang bước mua sắm' : ' cấp 1'}.`;
        await Notification.create({
            ...(tenantId ? { tenantId } : {}),
            recipientId: request.requesterId,
            title: status === 'rejected' ? 'Đề xuất mua sắm bị từ chối' : 'Đề xuất mua sắm đã được duyệt',
            message: status === 'rejected' ? (request.rejectionReason || 'Đề xuất chưa được phê duyệt.') : approvedMessage,
            type: 'system', link: '/facilities', createdBy: req.user._id
        });

        // Khi đề xuất được phê duyệt ngân sách Cấp 2 -> thông báo cho Kế toán lập đơn đặt hàng (PO)
        if (request.status === 'approved_l2') {
            try {
                const accountants = await User.find({
                    ...tenantFilter,
                    role: 'accountant',
                    status: 'active',
                    _id: { $ne: req.user._id }
                }).select('_id').lean();
                if (accountants.length > 0) {
                    await Notification.insertMany(
                        accountants.map((acc) => ({
                            ...(tenantId ? { tenantId } : {}),
                            recipientId: acc._id,
                            title: 'Đề xuất mua sắm đã duyệt ngân sách Cấp 2',
                            message: `Đề xuất mua sắm của ${request.requesterName || 'nhân sự'} (dự kiến ${Number(request.totalEstimatedCost || 0).toLocaleString('vi-VN')}đ) đã được ${approverName} duyệt Cấp 2. Kế toán có thể lập Đơn đặt hàng.`,
                            type: 'system',
                            link: '/facilities',
                            createdBy: req.user._id,
                            metadata: { procurementRequestId: request._id, status: 'approved_l2' }
                        }))
                    );
                }
            } catch (notifErr) {
                logUnexpectedControllerError('Không thể gửi thông báo duyệt Cấp 2 sang Kế toán:', notifErr.message);
            }
        }

        res.json({ message: 'Duyệt đề xuất thành công', data: request });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể xử lý phê duyệt đề xuất mua sắm');
    }
};

// ==============================
// 3. Đơn đặt hàng
// ==============================
const createPurchaseOrder = async (req, res) => {
    try {
        const { requestId, supplierId, supplierName: manualSupplierName, items, expectedDelivery, note } = req.body;
        if (!requestId || !mongoose.isValidObjectId(requestId) || !Array.isArray(items) || !items.length) {
            return res.status(400).json({ message: 'Cần chọn đề xuất và ít nhất một hạng mục đặt hàng' });
        }

        // Kiểm tra đề xuất đã được duyệt chưa
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const request = await ProcurementRequest.findOne({ _id: requestId, ...tenantFilter });
        if (!request) return res.status(404).json({ message: 'Không tìm thấy đề xuất' });
        assertCampusWriteAccess(req, request.campusCode || request.campus);
        if (request.status !== 'approved_l2') {
            return res.status(409).json({ message: request.status === 'purchased' ? 'Đề xuất này đã có đơn đặt hàng' : 'Đề xuất chưa được phê duyệt để đặt hàng' });
        }
        if (await PurchaseOrder.exists({ requestId, status: { $ne: 'cancelled' }, ...tenantFilter })) return res.status(409).json({ message: 'Đề xuất này đã có đơn đặt hàng' });

        // Kiểm tra supplier
        let supplier = null;
        let supplierName = String(manualSupplierName || '').trim();
        if (supplierId) {
            if (!mongoose.isValidObjectId(supplierId)) return res.status(400).json({ message: 'Nhà cung cấp không hợp lệ' });
            supplier = await Supplier.findOne({ _id: supplierId, ...tenantFilter });
            if (!supplier || supplier.status !== 'active') return res.status(422).json({ message: 'Nhà cung cấp không tồn tại hoặc đang ngừng hợp tác' });
            supplierName = supplier.name;
        }
        if (!supplierName || supplierName.length > 160) return res.status(422).json({ message: 'Vui lòng chọn hoặc nhập tên nhà cung cấp hợp lệ' });

        const deliveryResult = parseExpectedDelivery(expectedDelivery);
        if (deliveryResult.error) return res.status(422).json({ message: deliveryResult.error });

        // Tính tổng tiền
        let totalAmount = 0;
        const processedItems = items.map(item => {
            const itemId = String(item.itemId || '').trim();
            const quantity = Number(item.quantity);
            const unitPrice = Number(item.unitPrice);
            if (!String(item.itemName || '').trim() || !Number.isInteger(quantity) || quantity <= 0 || quantity > 100000 || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100000000000) {
                throw Object.assign(new Error('Mỗi hạng mục phải có tên, số lượng lớn hơn 0 và đơn giá hợp lệ'), { statusCode: 422 });
            }
            const total = unitPrice * quantity;
            totalAmount += total;
            return {
                ...item,
                // Đề xuất nhập tay không có mặt hàng danh mục, nên không gửi
                // chuỗi rỗng vào trường ObjectId của Mongoose.
                itemId: itemId || undefined,
                itemName: String(item.itemName).trim(),
                quantity,
                unitPrice,
                totalPrice: total
            };
        });
        const poItemIds = [...new Set(processedItems.map((it) => it.itemId).filter(Boolean).map(String))];
        if (poItemIds.length > 0) {
            if (poItemIds.some((idVal) => !isValidObjectId(idVal))) {
                return res.status(422).json({ message: 'Mã danh mục vật tư trong đơn hàng không hợp lệ' });
            }
            const validPoItems = await ItemMaster.countDocuments({ _id: { $in: poItemIds }, ...tenantFilter });
            if (validPoItems !== poItemIds.length) {
                return res.status(422).json({ message: 'Danh mục vật tư trong đơn hàng không thuộc phạm vi trường' });
            }
        }

        const orderCode = `PO-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

        const order = await runSafeTransaction(async (session) => {
            const sessionOpt = session ? { session } : {};
            const lockedRequest = await ProcurementRequest.findOneAndUpdate(
                { _id: requestId, status: 'approved_l2', ...tenantFilter },
                { $set: { status: 'purchased' } },
                { returnDocument: 'after', ...sessionOpt }
            );
            if (!lockedRequest) {
                throw Object.assign(new Error('Đề xuất này đã có đơn đặt hàng hoặc trạng thái vừa thay đổi'), { statusCode: 409 });
            }

            const [createdOrder] = await PurchaseOrder.create([{
                ...(tenantId ? { tenantId } : {}),
                orderCode,
                requestId,
                supplierId: supplier?._id || null,
                supplierName,
                items: processedItems,
                totalAmount,
                expectedDelivery: deliveryResult.date,
                status: 'ordered',
                createdBy: req.user._id,
                note: String(note || '').trim().slice(0, 500)
            }], sessionOpt);

            return createdOrder;
        });

        res.status(201).json({ message: 'Tạo đơn đặt hàng thành công', data: order });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ message: 'Đề xuất này đã có đơn đặt hàng, vui lòng tải lại danh sách' });
        logUnexpectedControllerError(err);
        res.status(err.statusCode || 500).json({ message: err.message || 'Không thể tạo đơn đặt hàng' });
    }
};

const getPurchaseOrders = async (req, res) => {
    try {
        if (!['admin', 'principal', 'accountant'].includes(req.user.role)) return res.status(403).json({ message: 'Bạn không có quyền xem đơn đặt hàng' });
        const { status } = req.query;
        const filter = {};
        if (typeof status === 'string' && status.trim()) filter.status = status.trim();
        const tenantFilter = buildTenantFilter(req);
        const targetCampus = resolveEffectiveReadCampus(req);
        if (targetCampus) {
            const scopedReqIds = await ProcurementRequest.distinct(
                '_id',
                mergeFilterWithCampus({ ...tenantFilter }, buildCampusMongoCondition(targetCampus))
            );
            filter.requestId = { $in: scopedReqIds };
        }
        const orders = await PurchaseOrder.find({ ...filter, ...tenantFilter }).sort({ orderDate: -1 });
        res.json({ message: 'Lấy danh sách đơn hàng thành công', data: orders });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

const updatePurchaseOrderStatus = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Mã đơn hàng không hợp lệ' });
        const { status } = req.body || {};
        if (!['delivered', 'cancelled'].includes(status)) return res.status(400).json({ message: 'Chỉ có thể xác nhận đã giao hoặc hủy đơn' });
        const tenantFilter = buildTenantFilter(req);
        const current = await PurchaseOrder.findOne({ _id: id, ...tenantFilter });
        if (!current) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
        if (current.requestId) {
            const linkedReq = await ProcurementRequest.findOne({ _id: current.requestId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (linkedReq) {
                assertCampusWriteAccess(req, linkedReq.campusCode || linkedReq.campus);
            }
        }
        if (current.status !== 'ordered') return res.status(409).json({ message: 'Chỉ đơn đang đặt mới có thể xác nhận giao hoặc hủy' });
        if (status === 'cancelled') {
            if (Number(current.paidAmount || 0) > 0) {
                return res.status(409).json({ message: 'Đơn hàng đã phát sinh thanh toán nên không thể hủy' });
            }
            const [hasExpense, hasAsset, hasDelivery] = await Promise.all([
                PurchaseExpense.exists({ purchaseOrderId: current._id, status: { $ne: 'rejected' }, ...tenantFilter }),
                Asset.exists({ purchaseOrderId: current._id, ...tenantFilter }),
                SupplierDelivery.exists({ purchaseOrderId: current._id, ...tenantFilter })
            ]);
            if (hasExpense || hasAsset || hasDelivery) {
                return res.status(409).json({
                    message: 'Đơn hàng đã gắn chứng từ chi mua sắm, biên bản giao nhận cổng hoặc tài sản nên không thể hủy'
                });
            }
        }
        const order = await runSafeTransaction(async (session) => {
            const sessionOpt = session ? { session } : {};
            const updatedOrder = await PurchaseOrder.findOneAndUpdate({ _id: id, ...tenantFilter }, { status }, { returnDocument: 'after', ...sessionOpt });
            if (status === 'cancelled' && current.requestId) {
                await ProcurementRequest.updateOne(
                    { _id: current.requestId, status: 'purchased', ...tenantFilter },
                    { $set: { status: 'approved_l2' } },
                    sessionOpt
                );
            }
            return updatedOrder;
        });
        res.json({ message: 'Cập nhật đơn hàng thành công', data: order });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể cập nhật trạng thái đơn hàng');
    }
};

const updatePurchaseOrderDetails = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Mã đơn hàng không hợp lệ' });
        const deliveryResult = parseExpectedDelivery(req.body.expectedDelivery);
        if (deliveryResult.error) return res.status(422).json({ message: deliveryResult.error });
        const tenantFilter = buildTenantFilter(req);
        const order = await PurchaseOrder.findOne({ _id: id, ...tenantFilter });
        if (!order) return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
        if (order.requestId) {
            const linkedReq = await ProcurementRequest.findOne({ _id: order.requestId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (linkedReq) {
                assertCampusWriteAccess(req, linkedReq.campusCode || linkedReq.campus);
            }
        }
        if (order.status !== 'ordered') return res.status(409).json({ message: 'Chỉ đơn đang đặt mới được sửa ngày giao' });
        order.expectedDelivery = deliveryResult.date;
        order.note = String(req.body.note ?? order.note ?? '').trim().slice(0, 500);
        await order.save();
        res.json({ message: 'Đã cập nhật thông tin giao hàng', data: order });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể cập nhật thông tin giao hàng');
    }
};

const getProcurementSuppliers = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const suppliers = await Supplier.find({ status: 'active', ...tenantFilter }).select('name code contactPerson phone categories rating').sort({ name: 1 });
        res.json({ success: true, data: suppliers });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ success: false, message: 'Không thể tải danh sách nhà cung cấp' });
    }
};

// ==============================
// 4. Quản lý tài sản
// ==============================
const createAsset = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const allowed = pickAllowed(req.body, ASSET_EDITABLE_FIELDS);
        const resolvedOriginalCost = Number(allowed.originalCost ?? allowed.purchaseValue ?? 0);
        if (!Number.isFinite(resolvedOriginalCost) || resolvedOriginalCost < 0) {
            return res.status(422).json({ message: 'Nguyên giá mua sắm phải là số không âm' });
        }
        allowed.originalCost = resolvedOriginalCost;
        if (allowed.residualValue == null && allowed.currentValue != null) {
            const curVal = Number(allowed.currentValue);
            if (Number.isFinite(curVal) && curVal >= 0) allowed.residualValue = curVal;
        }
        delete allowed.purchaseValue;
        delete allowed.currentValue;
        if (allowed.itemId) {
            if (!isValidObjectId(allowed.itemId) || !(await ItemMaster.exists({ _id: allowed.itemId, ...tenantFilter }))) {
                return res.status(422).json({ message: 'Mã danh mục vật tư không hợp lệ hoặc không thuộc cơ sở trường' });
            }
        } else {
            delete allowed.itemId;
        }
        if (allowed.purchaseOrderId) {
            if (!isValidObjectId(allowed.purchaseOrderId) || !(await PurchaseOrder.exists({ _id: allowed.purchaseOrderId, ...tenantFilter }))) {
                return res.status(422).json({ message: 'Mã đơn đặt hàng không hợp lệ hoặc không thuộc cơ sở trường' });
            }
        } else {
            delete allowed.purchaseOrderId;
        }
        if (allowed.assignedTo) {
            const targetUser = isValidObjectId(allowed.assignedTo)
                ? await User.findOne({ _id: allowed.assignedTo, ...tenantFilter }).select('_id profile username').lean()
                : null;
            if (!targetUser) {
                return res.status(422).json({ message: 'Người được giao quản lý tài sản không hợp lệ' });
            }
            allowed.assignedToName = targetUser.profile?.fullName || targetUser.username;
        } else {
            delete allowed.assignedTo;
        }
        let assetCampus;
        if (allowed.classroomId) {
            const targetClassroom = isValidObjectId(allowed.classroomId)
                ? await Classroom.findOne({ _id: allowed.classroomId, ...tenantFilter }).select('_id name campus campusCode').lean()
                : null;
            if (!targetClassroom) {
                return res.status(422).json({ message: 'Lớp học sử dụng tài sản không hợp lệ' });
            }
            assetCampus = assertCampusWriteAccess(req, targetClassroom.campusCode || targetClassroom.campus);
            if (!allowed.location) allowed.location = targetClassroom.name;
        } else {
            delete allowed.classroomId;
            assetCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
        }
        allowed.campusCode = assetCampus.code;
        allowed.campus = assetCampus.name;
        const asset = await runSafeTransaction(async (session) => {
            const sessionOpt = session ? { session } : undefined;
            const purchaseMonth = (resolvedOriginalCost > 0 || allowed.purchaseDate)
                ? resolveAccountingMonthFromDate(allowed.purchaseDate || new Date())
                : '';
            if (purchaseMonth) {
                await lockOpenPeriod(purchaseMonth, session, req);
            }
            const [createdAsset] = await Asset.create([{ ...allowed, ...(tenantId ? { tenantId } : {}) }], sessionOpt);
            return createdAsset;
        });
        res.status(201).json({ message: 'Tạo tài sản thành công', data: asset });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể tạo tài sản');
    }
};

const getAssets = async (req, res) => {
    try {
        if (!['admin', 'principal', 'accountant', 'teacher'].includes(req.user.role)) {
            return res.status(403).json({ message: 'Bạn không có quyền xem danh mục tài sản' });
        }
        const { status, category, assignedTo } = req.query;
        const filter = {};
        if (status && typeof status === 'string') filter.status = status;
        if (category && typeof category === 'string') filter.category = category;
        if (assignedTo) {
            if (!isValidObjectId(assignedTo)) return res.status(400).json({ message: 'ID người quản lý tài sản không hợp lệ' });
            filter.assignedTo = assignedTo;
        }
        const tenantFilter = buildTenantFilter(req);
        if (req.user.role === 'teacher') {
            const teacherClassrooms = await Classroom.find({
                ...tenantFilter,
                $or: [{ homeroomTeacherId: req.user._id }, { 'teachers.teacherId': req.user._id }]
            }).select('_id name').lean();
            const classIds = teacherClassrooms.map((c) => c._id);
            const classNames = teacherClassrooms.map((c) => c.name).filter(Boolean);
            filter.$or = [
                { assignedTo: req.user._id },
                ...(classIds.length ? [{ classroomId: { $in: classIds } }] : []),
                ...(classNames.length ? [{ location: { $in: classNames } }] : [])
            ];
        }
        const targetCampus = resolveEffectiveReadCampus(req);
        const finalFilter = mergeFilterWithCampus(
            { ...filter, ...tenantFilter },
            buildCampusMongoCondition(targetCampus)
        );
        const assets = await Asset.find(finalFilter).sort({ createdAt: -1 }).lean();
        res.json({ message: 'Lấy danh sách tài sản thành công', data: assets });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể tải danh sách tài sản');
    }
};

const updateAsset = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID tài sản không hợp lệ' });
        const tenantFilter = buildTenantFilter(req);
        const allowed = pickAllowed(req.body, ASSET_EDITABLE_FIELDS);
        if (allowed.originalCost == null && allowed.purchaseValue != null) {
            allowed.originalCost = Number(allowed.purchaseValue);
        }
        if (allowed.originalCost != null && (!Number.isFinite(Number(allowed.originalCost)) || Number(allowed.originalCost) < 0)) {
            return res.status(422).json({ message: 'Nguyên giá tài sản phải là số không âm' });
        }
        if (allowed.residualValue == null && allowed.currentValue != null) {
            allowed.residualValue = Number(allowed.currentValue);
        }
        delete allowed.purchaseValue;
        delete allowed.currentValue;
        if (Object.hasOwn(allowed, 'itemId')) {
            if (allowed.itemId) {
                if (!isValidObjectId(allowed.itemId) || !(await ItemMaster.exists({ _id: allowed.itemId, ...tenantFilter }))) {
                    return res.status(422).json({ message: 'Mã danh mục vật tư không hợp lệ hoặc không thuộc cơ sở trường' });
                }
            } else {
                allowed.itemId = null;
            }
        }
        if (Object.hasOwn(allowed, 'purchaseOrderId')) {
            if (allowed.purchaseOrderId) {
                if (!isValidObjectId(allowed.purchaseOrderId) || !(await PurchaseOrder.exists({ _id: allowed.purchaseOrderId, ...tenantFilter }))) {
                    return res.status(422).json({ message: 'Mã đơn đặt hàng không hợp lệ hoặc không thuộc cơ sở trường' });
                }
            } else {
                allowed.purchaseOrderId = null;
            }
        }
        if (Object.hasOwn(allowed, 'assignedTo')) {
            if (allowed.assignedTo) {
                const targetUser = isValidObjectId(allowed.assignedTo)
                    ? await User.findOne({ _id: allowed.assignedTo, ...tenantFilter }).select('_id profile username').lean()
                    : null;
                if (!targetUser) {
                    return res.status(422).json({ message: 'Người quản lý tài sản không hợp lệ' });
                }
                allowed.assignedToName = targetUser.profile?.fullName || targetUser.username;
            } else {
                allowed.assignedTo = null;
                allowed.assignedToName = '';
            }
        }
        if (Object.hasOwn(allowed, 'classroomId')) {
            if (allowed.classroomId) {
                const targetClassroom = isValidObjectId(allowed.classroomId)
                    ? await Classroom.findOne({ _id: allowed.classroomId, ...tenantFilter }).select('_id campus campusCode').lean()
                    : null;
                if (!targetClassroom) {
                    return res.status(422).json({ message: 'Lớp học sử dụng tài sản không hợp lệ' });
                }
                const nextClsCampus = assertCampusWriteAccess(req, targetClassroom.campusCode || targetClassroom.campus);
                allowed.campusCode = nextClsCampus.code;
                allowed.campus = nextClsCampus.name;
            } else {
                allowed.classroomId = null;
            }
        } else if (req.body?.campusCode || req.body?.campus) {
            const explicitCampus = assertCampusWriteAccess(req, req.body.campusCode || req.body.campus);
            allowed.campusCode = explicitCampus.code;
            allowed.campus = explicitCampus.name;
        }
        const asset = await runSafeTransaction(async (session) => {
            const existingAsset = await Asset.findOne({ _id: id, ...tenantFilter }).session(session);
            if (!existingAsset) return null;
            assertCampusWriteAccess(req, existingAsset.campusCode || existingAsset.campus);
            const financialTouched =
                Object.hasOwn(allowed, 'originalCost') ||
                Object.hasOwn(allowed, 'residualValue') ||
                Object.hasOwn(allowed, 'purchaseDate');
            if (financialTouched) {
                const monthsToLock = new Set();
                const prevMonth = resolveAccountingMonthFromDate(existingAsset.purchaseDate);
                const nextMonth = resolveAccountingMonthFromDate(allowed.purchaseDate || existingAsset.purchaseDate);
                if (prevMonth) monthsToLock.add(prevMonth);
                if (nextMonth) monthsToLock.add(nextMonth);
                for (const ym of [...monthsToLock].sort()) {
                    await lockOpenPeriod(ym, session, req);
                }
            }
            return Asset.findOneAndUpdate(
                { _id: id, ...tenantFilter },
                { $set: allowed },
                { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
            );
        });
        if (!asset) return res.status(404).json({ message: 'Không tìm thấy tài sản' });
        res.json({ message: 'Cập nhật tài sản thành công', data: asset });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể cập nhật tài sản');
    }
};

const deleteAsset = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'ID tài sản không hợp lệ' });
        const tenantFilter = buildTenantFilter(req);

        await runSafeTransaction(async (session) => {
            const currentAsset = await Asset.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
            if (!currentAsset) {
                throw Object.assign(new Error('Không tìm thấy tài sản'), { statusCode: 404 });
            }
            assertCampusWriteAccess(req, currentAsset.campusCode || currentAsset.campus);

            const hasMaintenance = Array.isArray(currentAsset.maintenanceHistory) && currentAsset.maintenanceHistory.length > 0;
            if (currentAsset.status === 'liquidated' || hasMaintenance || currentAsset.purchaseOrderId) {
                throw Object.assign(
                    new Error('Tài sản đã gắn đơn đặt hàng, phát sinh bảo trì hoặc đã thanh lý nên không được xóa vĩnh viễn; vui lòng thực hiện nghiệp vụ Thanh lý tài sản.'),
                    { statusCode: 409 }
                );
            }
            if (currentAsset.assignedTo || currentAsset.classroomId) {
                throw Object.assign(
                    new Error('Tài sản đang được bàn giao cho nhân sự hoặc lớp học sử dụng; vui lòng thu hồi bàn giao hoặc thực hiện Thanh lý tài sản.'),
                    { statusCode: 409 }
                );
            }
            const pendingHandover = await StaffHandover.exists({
                ...tenantFilter,
                status: { $in: ['draft', 'scheduled'] },
                items: { $elemMatch: { kind: 'asset', referenceId: currentAsset._id } }
            }).session(session);
            if (pendingHandover) {
                throw Object.assign(
                    new Error('Tài sản đang nằm trong biên bản bàn giao công việc chưa hoàn tất nên không thể xóa.'),
                    { statusCode: 409 }
                );
            }

            if (Number(currentAsset.originalCost || 0) > 0 && currentAsset.purchaseDate) {
                const purchaseMonth = resolveAccountingMonthFromDate(currentAsset.purchaseDate);
                if (purchaseMonth) {
                    await lockOpenPeriod(purchaseMonth, session, req);
                }
            }

            await Asset.deleteOne({ _id: currentAsset._id, ...tenantFilter }, session ? { session } : undefined);
        });

        res.json({ message: 'Xóa tài sản thành công' });
    } catch (err) {
        logUnexpectedControllerError('Xóa tài sản', err);
        return sendControllerError(res, err, 'Không thể xóa tài sản');
    }
};

// Thêm bảo trì tài sản
const addMaintenance = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID tài sản không hợp lệ' });
        const cost = Number(req.body?.cost ?? 0);
        if (!Number.isFinite(cost) || cost < 0) {
            return res.status(422).json({ message: 'Chi phí bảo trì phải là số không âm' });
        }
        const tenantFilter = buildTenantFilter(req);
        const safeMaint = pickAllowed(req.body, MAINTENANCE_FIELDS);
        const effectiveMaintDate = safeMaint.maintenanceDate || new Date();
        const maintenanceRecord = {
            maintenanceDate: effectiveMaintDate,
            description: String(safeMaint.description || '').trim().slice(0, 500),
            contractor: String(safeMaint.contractor || '').trim().slice(0, 160),
            ...(safeMaint.nextMaintenanceDate ? { nextMaintenanceDate: safeMaint.nextMaintenanceDate } : {}),
            note: String(safeMaint.note || '').trim().slice(0, 500),
            cost,
            recordedBy: req.user._id
        };

        const asset = await runSafeTransaction(async (session) => {
            const current = await Asset.findOne({ _id: id, ...tenantFilter }).select('status campus campusCode').session(session);
            if (!current) {
                throw Object.assign(new Error('Không tìm thấy tài sản'), { statusCode: 404 });
            }
            assertCampusWriteAccess(req, current.campusCode || current.campus);
            if (current.status === 'liquidated') {
                throw Object.assign(new Error('Tài sản đã thanh lý, không thể ghi nhận bảo trì mới'), { statusCode: 409 });
            }
            const maintMonth = resolveAccountingMonthFromDate(effectiveMaintDate);
            if (maintMonth) {
                await lockOpenPeriod(maintMonth, session, req);
            }
            return Asset.findOneAndUpdate(
                { _id: id, status: { $ne: 'liquidated' }, ...tenantFilter },
                {
                    $push: { maintenanceHistory: maintenanceRecord },
                    $set: { status: 'maintenance' }
                },
                { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
            );
        });

        res.json({ message: 'Thêm bảo trì thành công', data: asset });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể ghi nhận bảo trì tài sản');
    }
};

// Thanh lý tài sản
const liquidateAsset = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'ID tài sản không hợp lệ' });
        const { liquidationDate, liquidationValue = 0, reason, note } = req.body || {};
        const numericValue = Number(liquidationValue ?? 0);
        if (!Number.isFinite(numericValue) || numericValue < 0) {
            return res.status(422).json({ message: 'Giá trị thanh lý phải là số không âm' });
        }
        const tenantFilter = buildTenantFilter(req);
        const effectiveLiqDate = liquidationDate || new Date();

        const asset = await runSafeTransaction(async (session) => {
            const current = await Asset.findOne({ _id: id, ...tenantFilter }).select('status campus campusCode').session(session);
            if (!current) {
                throw Object.assign(new Error('Không tìm thấy tài sản'), { statusCode: 404 });
            }
            assertCampusWriteAccess(req, current.campusCode || current.campus);
            if (current.status === 'liquidated') {
                throw Object.assign(new Error('Tài sản này đã được thanh lý trước đó'), { statusCode: 409 });
            }
            const pendingHandover = await StaffHandover.exists({
                ...tenantFilter,
                status: { $in: ['draft', 'scheduled'] },
                items: { $elemMatch: { kind: 'asset', referenceId: current._id } }
            }).session(session);
            if (pendingHandover) {
                throw Object.assign(
                    new Error('Tài sản đang nằm trong biên bản bàn giao công việc chưa hoàn tất; vui lòng xử lý bàn giao trước khi thanh lý.'),
                    { statusCode: 409 }
                );
            }
            const liqMonth = resolveAccountingMonthFromDate(effectiveLiqDate);
            if (liqMonth) {
                await lockOpenPeriod(liqMonth, session, req);
            }
            const updated = await Asset.findOneAndUpdate(
                { _id: id, status: { $ne: 'liquidated' }, ...tenantFilter },
                {
                    $set: {
                        liquidation: {
                            liquidationDate: effectiveLiqDate,
                            liquidationValue: numericValue,
                            reason: String(reason || '').trim(),
                            approvedBy: req.user._id,
                            approvedByName: req.user.profile?.fullName || req.user.username || 'Quản trị viên',
                            note: String(note || '').trim()
                        },
                        status: 'liquidated',
                        assignedTo: null,
                        assignedToName: '',
                        classroomId: null
                    }
                },
                { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
            );
            if (!updated) {
                throw Object.assign(new Error('Tài sản này đã được thanh lý trước đó'), { statusCode: 409 });
            }
            return updated;
        });

        res.json({ message: 'Thanh lý tài sản thành công', data: asset });
    } catch (err) {
        logUnexpectedControllerError(err);
        return sendControllerError(res, err, 'Không thể thanh lý tài sản');
    }
};

module.exports = {
    createItem,
    getItems,
    updateItem,
    deleteItem,
    createProcurementRequest,
    getProcurementRequests,
    approveProcurementRequest,
    createPurchaseOrder,
    getPurchaseOrders,
    updatePurchaseOrderStatus,
    updatePurchaseOrderDetails,
    getProcurementSuppliers,
    createAsset,
    getAssets,
    updateAsset,
    deleteAsset,
    addMaintenance,
    liquidateAsset
};
