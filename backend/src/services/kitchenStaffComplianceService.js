'use strict';

/**
 * Hồ sơ ATTP & sức khỏe của người trực tiếp chế biến (Luật ATTP 55/2010, Điều 19 & 25).
 *
 * Nguyên tắc: máy chủ tự xác định hồ sơ "đạt" từ giấy tờ thật (số giấy, ngày khám, hạn, nơi khám);
 * không bao giờ tin cờ `isValid` / câu kết luận sức khỏe do giao diện gửi lên, và mặc định là
 * "Chưa có giấy tờ" khi chưa khai báo.
 */

const { getWorkDate, startOfWorkDate } = require('../utils/dateHelpers');

const EXPIRY_WARNING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const HEALTH_FIT_RESULT_VI = 'Đủ điều kiện sức khỏe tiếp xúc trực tiếp thực phẩm';

const buildHttpError = (message, statusCode = 422) => Object.assign(new Error(message), { statusCode });

const parseOptionalDate = (value, label) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw buildHttpError(`${label} không hợp lệ`, 400);
    return parsed;
};

const cleanText = (value, max = 200) => String(value ?? '').trim().slice(0, max);

/**
 * Chuẩn hóa nhóm giấy tờ do người dùng nhập. Trả về `undefined` nếu body không gửi nhóm đó
 * (để lệnh cập nhật không ghi đè), hoặc object đã làm sạch.
 */
const normalizeKitchenStaffCredentials = (body = {}) => {
    const result = {};

    if (body.foodSafetyCert !== undefined) {
        const raw = body.foodSafetyCert && typeof body.foodSafetyCert === 'object' ? body.foodSafetyCert : {};
        const cert = {
            certNumber: cleanText(raw.certNumber, 80),
            issueDate: parseOptionalDate(raw.issueDate, 'Ngày cấp giấy xác nhận kiến thức ATTP'),
            expiryDate: parseOptionalDate(raw.expiryDate, 'Hạn giấy xác nhận kiến thức ATTP'),
            issuingOrganization: cleanText(raw.issuingOrganization, 160)
        };
        const hasAny = Boolean(cert.certNumber || cert.issueDate || cert.expiryDate);
        if (hasAny && (!cert.certNumber || !cert.expiryDate)) {
            throw buildHttpError('Giấy xác nhận kiến thức ATTP cần nhập đủ Số giấy và Ngày hết hạn (hoặc để trống cả nhóm nếu chưa có).');
        }
        if (cert.issueDate && cert.expiryDate && cert.issueDate > cert.expiryDate) {
            throw buildHttpError('Ngày cấp giấy ATTP không được sau ngày hết hạn.');
        }
        result.foodSafetyCert = cert;
    }

    if (body.healthCheck !== undefined) {
        const raw = body.healthCheck && typeof body.healthCheck === 'object' ? body.healthCheck : {};
        const health = {
            checkDate: parseOptionalDate(raw.checkDate, 'Ngày khám sức khỏe'),
            expiryDate: parseOptionalDate(raw.expiryDate, 'Hạn khám sức khỏe lại'),
            hospital: cleanText(raw.hospital, 160)
        };
        const hasAny = Boolean(health.checkDate || health.expiryDate || health.hospital);
        if (hasAny && (!health.checkDate || !health.expiryDate || !health.hospital)) {
            throw buildHttpError('Giấy khám sức khỏe cần nhập đủ Ngày khám, Hạn khám lại và Nơi khám (hoặc để trống cả nhóm nếu chưa có).');
        }
        if (health.checkDate && health.expiryDate && health.checkDate > health.expiryDate) {
            throw buildHttpError('Ngày khám sức khỏe không được sau hạn khám lại.');
        }
        if (health.checkDate && health.checkDate.getTime() > Date.now() + DAY_MS) {
            throw buildHttpError('Ngày khám sức khỏe không được ở tương lai.');
        }
        // Kết luận "đủ điều kiện" chỉ được ghi khi có giấy khám thật; không nhận câu kết luận từ giao diện.
        health.result = hasAny ? HEALTH_FIT_RESULT_VI : '';
        result.healthCheck = health;
    }

    return result;
};

const evaluateDocument = (expiryDate, requiredPresent, nowDate) => {
    if (!requiredPresent || !expiryDate) {
        return { status: 'missing', labelVi: 'Chưa có giấy tờ', daysRemaining: null };
    }
    const todayStart = startOfWorkDate(getWorkDate(nowDate));
    const expiry = new Date(expiryDate);
    const daysRemaining = Math.floor((expiry.getTime() - todayStart.getTime()) / DAY_MS);
    if (daysRemaining < 0) return { status: 'expired', labelVi: `Quá hạn ${Math.abs(daysRemaining)} ngày`, daysRemaining };
    if (daysRemaining <= EXPIRY_WARNING_DAYS) return { status: 'expiring_soon', labelVi: `Còn ${daysRemaining} ngày`, daysRemaining };
    return { status: 'valid', labelVi: 'Còn hiệu lực', daysRemaining };
};

/**
 * Đánh giá hồ sơ của 1 thành viên Tổ Bếp tại thời điểm `nowDate`.
 */
const evaluateKitchenStaffCompliance = (staff = {}, nowDate = new Date()) => {
    const cert = staff.foodSafetyCert || {};
    const health = staff.healthCheck || {};
    const foodSafety = evaluateDocument(cert.expiryDate, Boolean(String(cert.certNumber || '').trim()), nowDate);
    const healthCheck = evaluateDocument(
        health.expiryDate,
        Boolean(health.checkDate && String(health.hospital || '').trim()),
        nowDate
    );
    const ok = (s) => s === 'valid' || s === 'expiring_soon';
    return {
        foodSafety,
        healthCheck,
        isEligibleForDirectFoodHandling: ok(foodSafety.status) && ok(healthCheck.status),
        needsAttention: !ok(foodSafety.status) || !ok(healthCheck.status)
            || foodSafety.status === 'expiring_soon' || healthCheck.status === 'expiring_soon'
    };
};

/**
 * Ghép kết quả đánh giá vào bản ghi trả về API, đồng thời ghi đè các cờ cũ (`isValid`, `result`)
 * bằng giá trị máy chủ tự tính để giao diện cũ không hiển thị sai.
 */
const withKitchenStaffCompliance = (staff, nowDate = new Date()) => {
    const plain = staff && typeof staff.toObject === 'function' ? staff.toObject() : { ...staff };
    const compliance = evaluateKitchenStaffCompliance(plain, nowDate);
    const healthOk = compliance.healthCheck.status === 'valid' || compliance.healthCheck.status === 'expiring_soon';
    return {
        ...plain,
        foodSafetyCert: {
            ...(plain.foodSafetyCert || {}),
            isValid: compliance.foodSafety.status === 'valid' || compliance.foodSafety.status === 'expiring_soon'
        },
        healthCheck: {
            ...(plain.healthCheck || {}),
            result: healthOk ? HEALTH_FIT_RESULT_VI : compliance.healthCheck.labelVi
        },
        compliance
    };
};

module.exports = {
    EXPIRY_WARNING_DAYS,
    HEALTH_FIT_RESULT_VI,
    normalizeKitchenStaffCredentials,
    evaluateKitchenStaffCompliance,
    withKitchenStaffCompliance
};
