const mongoose = require('mongoose');
const Inventory = require('../models/zone5_nutrition/Inventory');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Supplier = require('../models/zone5_nutrition/Supplier');
const Classroom = require('../models/zone3_school/Classroom');
const { getWorkDate, isValidWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { DAY_MS, resolveIngredientStoragePolicy } = require('./foodStorageRegulationService');

const getTodayStart = () => startOfWorkDate(getWorkDate(new Date()));

const buildActor = (rawUser) => {
    // NOTE: Chấp nhận cả Mongoose Document lẫn object đã bị spread (`_id` nằm trong `_doc`).
    const user = rawUser && !rawUser._id && rawUser._doc ? { ...rawUser._doc, ...rawUser } : rawUser;
    if (!user || !user._id) {
        const error = new Error('Không xác định được người thực hiện giao dịch kho');
        error.statusCode = 401;
        throw error;
    }
    return {
        performedBy: user._id,
        performedByName: user.profile?.fullName || user.username || 'Nhân sự bếp'
    };
};

const MAX_INVENTORY_QUANTITY = 1_000_000;
const MAX_INVENTORY_UNIT_COST = 1_000_000_000;

/**
 * Phân tích ngày tháng an toàn, bắt buộc kiểm tra lịch thực với `isValidWorkDate`
 * cho mọi chuỗi bắt đầu bằng `YYYY-MM-DD` (chặn `2026-02-31` tự tràn sang tháng 3).
 */
const parseValidCalendarDate = (rawVal, label) => {
    if (typeof rawVal === 'boolean' || (typeof rawVal === 'object' && !(rawVal instanceof Date))) {
        const error = new Error(`${label} không hợp lệ`);
        error.statusCode = 400;
        throw error;
    }
    if (typeof rawVal === 'string') {
        const trimmed = rawVal.trim();
        if (!trimmed) {
            const error = new Error(`${label} không hợp lệ`);
            error.statusCode = 400;
            throw error;
        }
        const prefixMatch = /^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/.exec(trimmed);
        if (prefixMatch && !isValidWorkDate(prefixMatch[1])) {
            const error = new Error(`${label} không phải ngày lịch hợp lệ (YYYY-MM-DD)`);
            error.statusCode = 400;
            throw error;
        }
    }
    const parsed = new Date(rawVal);
    if (Number.isNaN(parsed.getTime())) {
        const error = new Error(`${label} không hợp lệ`);
        error.statusCode = 400;
        throw error;
    }
    return parsed;
};

const assertObjectId = (value, label) => {
    if (!isValidObjectId(value)) {
        const error = new Error(`${label} không hợp lệ`);
        error.statusCode = 400;
        throw error;
    }
};

const runInTransaction = (operation) => runSafeTransaction(
    operation,
    'MongoDB phải chạy Replica Set hoặc sharded cluster để ghi nhận giao dịch kho an toàn'
);

// MỘT quy tắc trạng thái lô duy nhất (dùng cho nhập / xuất / hoàn kho và đồng bộ danh sách kho):
// hết hạn trước hôm nay -> expired; còn hạn <= 3 ngày -> near_expiry; còn lại -> available.
const NEAR_EXPIRY_WINDOW_MS = 3 * DAY_MS;
const calculateLotStatus = (quantity, expiryDate, nowMs = Date.now()) => {
    if (quantity <= 0) return 'depleted';
    const exp = new Date(expiryDate);
    if (exp < getTodayStart()) return 'expired';
    if (exp.getTime() <= nowMs + NEAR_EXPIRY_WINDOW_MS) return 'near_expiry';
    return 'available';
};

const importInventory = async (payload, user, createBatchNumber) => {
    payload = (payload && typeof payload === 'object') ? payload : {};
    const {
        ingredientId,
        batchNumber,
        quantity,
        unit,
        costPerUnit,
        expiryDate,
        manufactureDate,
        supplierId,
        supplierName,
        storageLocation,
        storageMode,
        enforceRegulationCap = false
    } = payload;
    const importQuantity = (typeof quantity === 'boolean' || quantity === '' || typeof quantity === 'object') ? NaN : Number(quantity);
    const unitCost = (costPerUnit === undefined || costPerUnit === null || costPerUnit === '')
        ? 0
        : ((typeof costPerUnit === 'boolean' || typeof costPerUnit === 'object') ? NaN : Number(costPerUnit));
    const cleanSupplierInput = typeof supplierName === 'string' ? supplierName.trim() : '';
    if (!ingredientId || quantity === undefined || quantity === null || (!supplierId && !cleanSupplierInput)) {
        const error = new Error('Thiếu thông tin nhập kho nguyên liệu (cần mã nguyên liệu, số lượng và nhà cung cấp)'); error.statusCode = 400; throw error;
    }
    assertObjectId(ingredientId, 'ID nguyên liệu');
    if (supplierId) assertObjectId(supplierId, 'ID nhà cung cấp');
    if (!Number.isFinite(importQuantity) || importQuantity <= 0 || importQuantity > MAX_INVENTORY_QUANTITY) {
        const error = new Error('Số lượng nhập phải lớn hơn 0 và không vượt quá 1.000.000'); error.statusCode = 400; throw error;
    }
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > MAX_INVENTORY_UNIT_COST) {
        const error = new Error('Đơn giá nhập phải từ 0 đến tối đa 1.000.000.000 VND'); error.statusCode = 400; throw error;
    }
    // NOTE: Tuyệt đối chỉ lấy tenantId từ ngữ cảnh xác thực `user`, không bao giờ đọc từ `payload`
    const tenantId = user?.tenantId || user?.tenant || null;
    const tenantFilter = tenantId ? { tenantId } : { tenantId: null };
    let resolvedIngredientId = ingredientId;
    let ingredient = await IngredientMaster.findOne({ _id: ingredientId, ...tenantFilter }).lean();
    if (!ingredient && tenantId) {
        // Nếu Bếp chọn nguyên liệu từ Kho Chuẩn Hệ thống (tenantId: null, isSystemStandard: true),
        // tự động khởi tạo/ánh xạ sang danh mục nguyên liệu riêng của trường để cách ly tồn kho tuyệt đối.
        const sysIng = await IngredientMaster.findOne({ _id: ingredientId, tenantId: null, isSystemStandard: true, status: 'active' }).lean();
        if (sysIng) {
            const schoolIng = await IngredientMaster.findOneAndUpdate(
                { tenantId, code: sysIng.code },
                {
                    $setOnInsert: {
                        tenantId,
                        isSystemStandard: false,
                        name: sysIng.name,
                        code: sysIng.code,
                        category: sysIng.category,
                        unit: sysIng.unit,
                        caloriesPer100g: sysIng.caloriesPer100g || 0,
                        proteinPer100g: sysIng.proteinPer100g || 0,
                        fatPer100g: sysIng.fatPer100g || 0,
                        carbsPer100g: sysIng.carbsPer100g || 0,
                        standardPrice: sysIng.standardPrice || 0,
                        minStockAlert: sysIng.minStockAlert || 5,
                        allergens: sysIng.allergens || [],
                        description: sysIng.description || '',
                        status: 'active'
                    }
                },
                { upsert: true, returnDocument: 'after' }
            ).lean();
            ingredient = schoolIng;
            resolvedIngredientId = schoolIng._id;
        }
    }
    if (!ingredient) {
        const error = new Error('Không tìm thấy nguyên liệu'); error.statusCode = 404; throw error;
    }
    if (ingredient.status === 'inactive') {
        const error = new Error('Nguyên liệu đã ngừng sử dụng, không thể nhập kho mới'); error.statusCode = 422; throw error;
    }
    if (unit && String(unit).trim() !== ingredient.unit) {
        const error = new Error(`Đơn vị nhập kho (${unit}) không khớp với đơn vị chuẩn của nguyên liệu (${ingredient.unit})`);
        error.statusCode = 422;
        throw error;
    }

    // Xác định chính sách bảo quản pháp lý (Đồ tươi / Đồ mát / Cấp đông / Đồ khô)
    const inferredMode = storageMode
        || (/tủ đông|kho đông|cấp đông|-18/i.test(String(storageLocation || '')) ? 'frozen' : '');
    const storagePolicy = resolveIngredientStoragePolicy(ingredient, inferredMode);
    const resolvedStorageLocation = String(storageLocation || storagePolicy.defaultLocation || '').trim();
    if (!resolvedStorageLocation) {
        const error = new Error('Vui lòng chọn vị trí bảo quản cho lô hàng'); error.statusCode = 400; throw error;
    }

    const todayStart = getTodayStart();
    const defaultExpiry = new Date(todayStart.getTime() + storagePolicy.maxStorageDays * DAY_MS);
    const parsedExpiryDate = expiryDate ? parseValidCalendarDate(expiryDate, 'Hạn sử dụng') : defaultExpiry;

    // Bắt buộc chặn nhập hàng đã quá hạn sử dụng theo Bước 1 Kiểm thực (Mẫu số 1 - QĐ 1246/QĐ-BYT)
    if (parsedExpiryDate < todayStart) {
        const error = new Error(
            'Theo Mẫu số 1 Quyết định 1246/QĐ-BYT & Luật ATTP 55/2010/QH12: Nghiêm cấm nhập kho thực phẩm đã quá hạn sử dụng. Vui lòng lập biên bản từ chối nhận hàng từ nhà cung cấp.'
        );
        error.statusCode = 422;
        error.code = 'EXPIRED_ON_IMPORT';
        throw error;
    }

    const hardCapExpiryDate = new Date(todayStart.getTime() + (storagePolicy.hardCapDays || storagePolicy.maxStorageDays) * DAY_MS);
    if (enforceRegulationCap && parsedExpiryDate > hardCapExpiryDate) {
        const error = new Error(
            `Nhóm "${storagePolicy.storageTypeLabelVi}" (${ingredient.name}) chỉ được phép lưu kho tối đa ${storagePolicy.maxStorageDays} ngày (trần tối đa ${storagePolicy.hardCapDays} ngày) theo quy định ATTP trường mầm non. Nếu nhập hàng trữ đông sâu ≤ -18°C, hãy chọn chế độ Cấp đông.`
        );
        error.statusCode = 422;
        error.code = 'EXCEEDS_LEGAL_STORAGE_DAYS';
        throw error;
    }

    const parsedMfgDate = manufactureDate ? parseValidCalendarDate(manufactureDate, 'Ngày sản xuất') : null;
    if (parsedMfgDate && parsedMfgDate > parsedExpiryDate) {
        const error = new Error('Ngày sản xuất không được lớn hơn hạn sử dụng'); error.statusCode = 422; throw error;
    }

    const mustDisposeDate = storagePolicy.storageType === 'fresh' && parsedExpiryDate > hardCapExpiryDate
        ? hardCapExpiryDate
        : parsedExpiryDate;

    let verifiedSupplierId = undefined;
    let resolvedSupplierName = String(supplierName || '').trim();
    if (supplierId) {
        const supplier = await Supplier.findOne({ _id: supplierId, ...tenantFilter })
            .select('_id name code status categories foodSafetyCert')
            .lean();
        if (!supplier) {
            const error = new Error('Nhà cung cấp không tồn tại trong phạm vi trường');
            error.statusCode = 422;
            throw error;
        }
        if (supplier.status !== 'active') {
            const error = new Error(
                `Đối tác "${supplier.name}" (${supplier.code}) đang ở trạng thái "${supplier.status === 'suspended' ? 'Tạm đình chỉ VSATTP' : 'Ngừng hợp tác'}". Nghiêm cấm nhập thực phẩm từ nhà cung cấp này.`
            );
            error.statusCode = 422;
            error.code = 'SUPPLIER_VSATTP_BLOCKED';
            throw error;
        }
        const isEquipmentOnly =
            Array.isArray(supplier.categories) &&
            supplier.categories.length > 0 &&
            supplier.categories.every((c) => c === 'equipment');
        if (isEquipmentOnly) {
            const error = new Error(
                `Đối tác "${supplier.name}" (${supplier.code}) chỉ đăng ký cung cấp dụng cụ/thiết bị bếp, không đủ tư cách cung ứng nguyên liệu thực phẩm.`
            );
            error.statusCode = 422;
            error.code = 'SUPPLIER_VSATTP_BLOCKED';
            throw error;
        }
        const cert = supplier.foodSafetyCert || {};
        if (!String(cert.certNumber || '').trim()) {
            const error = new Error(
                `Đối tác "${supplier.name}" (${supplier.code}) chưa khai báo số Giấy chứng nhận cơ sở đủ điều kiện VSATTP theo Điều 35 Luật ATTP 55/2010/QH12 & Điều 8 TTLT 13/2016/TTLT-BYT-BGDĐT. Vui lòng cập nhật hồ sơ GCN trước khi nhập thực phẩm.`
            );
            error.statusCode = 422;
            error.code = 'SUPPLIER_VSATTP_BLOCKED';
            throw error;
        }
        // Chỉ chặn ở đây khi bị THU HỒI; hết hạn được kiểm riêng bên dưới theo ngày hết hạn thực tế.
        if (cert.isRevoked === true || (cert.isRevoked === undefined && cert.isValid === false)) {
            const error = new Error(
                `Giấy chứng nhận VSATTP của đối tác "${supplier.name}" (${supplier.code}) đã bị thu hồi hoặc không hợp lệ theo Bước 1 QĐ 1246/QĐ-BYT.`
            );
            error.statusCode = 422;
            error.code = 'SUPPLIER_VSATTP_BLOCKED';
            throw error;
        }
        if (cert.expiryDate) {
            const certExpDate = new Date(cert.expiryDate);
            if (!Number.isNaN(certExpDate.getTime())) {
                const certExpDayStart = startOfWorkDate(getWorkDate(certExpDate));
                if (certExpDayStart < todayStart) {
                    const expText = getWorkDate(certExpDate).split('-').reverse().join('/');
                    const error = new Error(
                        `Giấy chứng nhận VSATTP của đối tác "${supplier.name}" (${supplier.code}) đã hết hạn từ ngày ${expText} (Luật ATTP 55/2010/QH12). Vui lòng yêu cầu đối tác cập nhật GCN mới trước khi nhập hàng.`
                    );
                    error.statusCode = 422;
                    error.code = 'SUPPLIER_VSATTP_BLOCKED';
                    throw error;
                }
            }
        }
        verifiedSupplierId = supplier._id;
        resolvedSupplierName = supplier.name;
    }
    const resolvedBatchNumber = String(batchNumber || createBatchNumber(resolvedIngredientId)).trim();
    const importedNow = new Date();

    return runInTransaction(async (session) => {
        // Trạng thái theo ngày hiệu lực (HSD nhãn, hoặc trần bảo quản của đồ tươi nếu sớm hơn)
        const status = calculateLotStatus(importQuantity, mustDisposeDate);
        const inventory = await Inventory.findOneAndUpdate(
            { ingredientId: resolvedIngredientId, batchNumber: resolvedBatchNumber, ...tenantFilter },
            {
                $inc: { quantity: importQuantity },
                $set: {
                    costPerUnit: unitCost,
                    supplierId: verifiedSupplierId,
                    supplierName: resolvedSupplierName,
                    storageLocation: resolvedStorageLocation,
                    storageType: storagePolicy.storageType,
                    storageGroup: storagePolicy.code,
                    maxStorageDays: storagePolicy.maxStorageDays,
                    mustDisposeDate,
                    recommendedTemp: storagePolicy.recommendedTemp,
                    ...(parsedMfgDate ? { manufactureDate: parsedMfgDate } : {}),
                    status
                },
                $setOnInsert: {
                    ...(tenantId ? { tenantId } : {}),
                    ingredientName: ingredient.name,
                    unit: ingredient.unit,
                    importedAt: importedNow,
                    expiryDate: parsedExpiryDate
                }
            },
            { returnDocument: 'after', upsert: true, session, setDefaultsOnInsert: true }
        );
        const transaction = await InventoryTransaction.create([{
            ...(tenantId ? { tenantId } : {}),
            type: 'import', ingredientId: resolvedIngredientId, ingredientName: ingredient.name, batchNumber: resolvedBatchNumber,
            quantity: importQuantity, unit: ingredient.unit, costPerUnit: unitCost,
            totalAmount: importQuantity * unitCost, supplierId: verifiedSupplierId, supplierName: resolvedSupplierName,
            storageLocation: resolvedStorageLocation,
            reason: `Nhập kho (${storagePolicy.storageTypeLabelVi} · Định mức lưu tối đa ${storagePolicy.maxStorageDays} ngày)`,
            ...buildActor(user),
            lotAllocations: [{ inventoryId: inventory._id, batchNumber: resolvedBatchNumber, quantity: importQuantity,
                unit: ingredient.unit, costPerUnit: unitCost, totalAmount: importQuantity * unitCost,
                expiryDate: inventory.expiryDate, storageLocation: resolvedStorageLocation }]
        }], { session });
        return { inventory, transaction: transaction[0], storagePolicy };
    });
};

const exportInventoryFEFO = async (payload, user) => {
    payload = (payload && typeof payload === 'object') ? payload : {};
    const { ingredientId, quantity, classroomId, className, mealDate, mealType, reason } = payload;
    const exportQuantity = (typeof quantity === 'boolean' || quantity === '' || typeof quantity === 'object') ? NaN : Number(quantity);
    if (!ingredientId || !Number.isFinite(exportQuantity) || exportQuantity <= 0 || exportQuantity > MAX_INVENTORY_QUANTITY) {
        const error = new Error('Cần gửi mã nguyên liệu và số lượng xuất dương hợp lệ (tối đa 1.000.000)'); error.statusCode = 400; throw error;
    }
    assertObjectId(ingredientId, 'ID nguyên liệu');
    if (classroomId) assertObjectId(classroomId, 'ID lớp học');
    if (reason !== undefined && reason !== null && typeof reason !== 'string') {
        const error = new Error('Lý do xuất kho phải là chuỗi ký tự hợp lệ'); error.statusCode = 400; throw error;
    }
    const parsedMealDate = mealDate ? parseValidCalendarDate(mealDate, 'Ngày bữa ăn') : new Date();

    // NOTE: Tuyệt đối chỉ lấy tenantId từ ngữ cảnh xác thực `user`, không đọc `payload.tenantId`
    const tenantId = user?.tenantId || user?.tenant || null;
    const tenantFilter = tenantId ? { tenantId } : { tenantId: null };

    return runInTransaction(async (session) => {
        const ingredient = await IngredientMaster.findOne({ _id: ingredientId, ...tenantFilter }).session(session);
        if (!ingredient) {
            const error = new Error('Không tìm thấy nguyên liệu'); error.statusCode = 404; throw error;
        }
        let resolvedClassName = String(className || '').trim();
        if (classroomId) {
            const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id name').session(session);
            if (!classroom) {
                const error = new Error('Lớp học nhận suất/nguyên liệu không tồn tại trong phạm vi trường');
                error.statusCode = 422;
                throw error;
            }
            if (!resolvedClassName) resolvedClassName = classroom.name;
        }
        const exportTodayStart = getTodayStart();
        const lots = await Inventory.find({
            ingredientId, ...tenantFilter, quantity: { $gt: 0 }, status: { $in: ['available', 'near_expiry'] }, expiryDate: { $gte: exportTodayStart },
            // Không xuất lô đã quá trần bảo quản (mustDisposeDate) dù HSD trên nhãn còn
            $or: [{ mustDisposeDate: null }, { mustDisposeDate: { $gte: exportTodayStart } }]
        }).sort({ expiryDate: 1, createdAt: 1, _id: 1 }).session(session);
        let remaining = exportQuantity;
        let totalAmount = 0;
        const lotAllocations = [];
        for (const lot of lots) {
            if (remaining <= 0) break;
            const deducted = Math.min(lot.quantity, remaining);
            lot.quantity -= deducted;
            lot.status = calculateLotStatus(lot.quantity, lot.mustDisposeDate || lot.expiryDate);
            await lot.save({ session });
            remaining -= deducted;
            const allocationAmount = deducted * (lot.costPerUnit || 0);
            totalAmount += allocationAmount;
            lotAllocations.push({ inventoryId: lot._id, batchNumber: lot.batchNumber, quantity: deducted, unit: lot.unit,
                costPerUnit: lot.costPerUnit || 0, totalAmount: allocationAmount, expiryDate: lot.expiryDate,
                storageLocation: lot.storageLocation || '' });
        }
        if (remaining > 0) {
            const error = new Error(`Tồn kho không đủ để xuất! Hiện còn ${exportQuantity - remaining} ${ingredient.unit}, yêu cầu xuất ${exportQuantity} ${ingredient.unit}`);
            error.statusCode = 409;
            throw error;
        }
        const transaction = await InventoryTransaction.create([{
            ...(tenantId ? { tenantId } : {}),
            type: 'export', ingredientId, ingredientName: ingredient.name, quantity: exportQuantity, unit: ingredient.unit,
            costPerUnit: totalAmount / exportQuantity, totalAmount, classroomId, className: resolvedClassName,
            mealDate: parsedMealDate, mealType: mealType || 'lunch',
            reason: (typeof reason === 'string' && reason.trim()) ? reason.trim() : 'Xuất chế biến bữa ăn học sinh', lotAllocations, ...buildActor(user)
        }], { session });
        return transaction[0];
    });
};

const returnUnusedInventory = async (lotId, payload, user) => {
    payload = (payload && typeof payload === 'object') ? payload : {};
    const { quantity, reason, rawAndSafe, sourceExportTransactionId } = payload;
    const returnQuantity = (typeof quantity === 'boolean' || quantity === '' || typeof quantity === 'object') ? NaN : Number(quantity);
    if (!Number.isFinite(returnQuantity) || returnQuantity <= 0 || returnQuantity > MAX_INVENTORY_QUANTITY) {
        const error = new Error('Số lượng hoàn trả phải lớn hơn 0 và không vượt quá 1.000.000'); error.statusCode = 400; throw error;
    }
    if (rawAndSafe !== true) {
        const error = new Error('Chỉ hoàn trả nguyên liệu chưa chế biến, còn nguyên trạng và bảo đảm an toàn'); error.statusCode = 400; throw error;
    }
    if (reason !== undefined && reason !== null && typeof reason !== 'string') {
        const error = new Error('Lý do hoàn trả phải là chuỗi ký tự hợp lệ'); error.statusCode = 400; throw error;
    }
    assertObjectId(lotId, 'ID lô hàng');
    assertObjectId(sourceExportTransactionId, 'ID phiếu xuất nguồn');

    // NOTE: Tuyệt đối chỉ lấy tenantId từ ngữ cảnh xác thực `user`, không đọc `payload.tenantId`
    const tenantId = user?.tenantId || user?.tenant || null;
    const tenantFilter = tenantId ? { tenantId } : { tenantId: null };

    return runInTransaction(async (session) => {
        // Không chạy truy vấn song song trong một MongoDB transaction: driver cần
        // tuần tự hóa transaction number trên cùng session.
        const lot = await Inventory.findOne({ _id: lotId, ...tenantFilter }).session(session);
        const sourceExport = await InventoryTransaction.findOne({
            _id: sourceExportTransactionId,
            type: 'export',
            ...tenantFilter
        }).session(session);
        if (!lot) { const error = new Error('Không tìm thấy lô hàng'); error.statusCode = 404; throw error; }
        if (!sourceExport) { const error = new Error('Không tìm thấy phiếu xuất nguồn hợp lệ'); error.statusCode = 404; throw error; }
        // Hết hạn theo ngày hiệu lực: HSD nhãn hoặc trần bảo quản đồ tươi (mustDisposeDate), lấy mốc sớm hơn
        const effectiveExpiry = lot.mustDisposeDate || lot.expiryDate;
        if (effectiveExpiry < getTodayStart()) { const error = new Error('Không thể hoàn trả lô hàng đã hết hạn hoặc đã quá thời hạn bảo quản, hãy lập biên bản hủy'); error.statusCode = 422; throw error; }
        if (lot.status === 'disposed') { const error = new Error('Không thể hoàn trả lô hàng đã xử lý hủy'); error.statusCode = 422; throw error; }
        const sourceAllocation = sourceExport.lotAllocations.find((allocation) => String(allocation.inventoryId) === String(lot._id));
        if (!sourceAllocation || String(sourceExport.ingredientId) !== String(lot.ingredientId)) {
            const error = new Error('Lô hàng không thuộc phiếu xuất nguồn đã chọn'); error.statusCode = 422; throw error;
        }
        const priorReturns = await InventoryTransaction.find({
            type: 'return', sourceExportTransactionId: sourceExport._id, sourceInventoryId: lot._id, ...tenantFilter
        }).session(session).select('quantity');
        const returnedBefore = priorReturns.reduce((total, transaction) => total + transaction.quantity, 0);
        const stillReturnable = sourceAllocation.quantity - returnedBefore;
        if (returnQuantity > stillReturnable) {
            const error = new Error(`Số lượng hoàn trả vượt quá lượng chưa hoàn của phiếu xuất (còn ${stillReturnable} ${lot.unit})`);
            error.statusCode = 422;
            throw error;
        }
        lot.quantity += returnQuantity;
        lot.status = calculateLotStatus(lot.quantity, lot.mustDisposeDate || lot.expiryDate);
        await lot.save({ session });
        // Hàng hoàn kho sát hạn: nhắc ưu tiên dùng / cấp đông / lập biên bản hủy
        const returnAdvisory = lot.status === 'near_expiry'
            ? `Lô ${lot.batchNumber} hoàn kho sát hạn (phải dùng/hủy trước ${getWorkDate(effectiveExpiry).split('-').reverse().join('/')}): ưu tiên dùng ngay ca kế tiếp, cấp đông ≤ -18°C nếu là đồ tươi, hoặc lập biên bản hủy nếu không dùng kịp.`
            : '';
        const transaction = await InventoryTransaction.create([{
            ...(tenantId ? { tenantId } : {}),
            type: 'return', ingredientId: lot.ingredientId, ingredientName: lot.ingredientName, batchNumber: lot.batchNumber,
            quantity: returnQuantity, unit: lot.unit, costPerUnit: lot.costPerUnit || 0,
            totalAmount: returnQuantity * (lot.costPerUnit || 0), sourceExportTransactionId: sourceExport._id,
            sourceInventoryId: lot._id, classroomId: sourceExport.classroomId, className: sourceExport.className,
            mealDate: sourceExport.mealDate, mealType: sourceExport.mealType,
            reason: String(reason || 'Hoàn trả nguyên liệu chưa sử dụng').trim(), ...buildActor(user),
            lotAllocations: [{ inventoryId: lot._id, batchNumber: lot.batchNumber, quantity: returnQuantity, unit: lot.unit,
                costPerUnit: lot.costPerUnit || 0, totalAmount: returnQuantity * (lot.costPerUnit || 0),
                expiryDate: lot.expiryDate, storageLocation: lot.storageLocation || '' }]
        }], { session });
        return { inventory: lot, transaction: transaction[0], returnAdvisory };
    });
};

module.exports = { importInventory, exportInventoryFEFO, returnUnusedInventory, calculateLotStatus, NEAR_EXPIRY_WINDOW_MS };
