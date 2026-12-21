const StudentCodeCounter = require('../models/zone3_school/StudentCodeCounter');
const mongoose = require('mongoose');
const { generateNextStudentCodeBySchoolYear } = require('./personCodeService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const {
    normalizeDietaryDeclaration,
    getEffectiveStudentAllergies,
    getEffectiveStudentDisease,
    hasRealAllergy,
    hasRealDietaryRestriction,
    resolveStudentHealthStatuses
} = require('../utils/healthDeclarationNormalizer');

const STUDENT_STATUSES = Object.freeze([
    'pending_admission', 'enrolled', 'temporarily_absent', 'withdrawn', 'transferred', 'graduated'
]);
const ACTIVE_CLASSROOM_STATUSES = new Set(['enrolled', 'temporarily_absent']);
const STATUS_TRANSITIONS = {
    pending_admission: new Set(['enrolled', 'withdrawn']),
    enrolled: new Set(['temporarily_absent', 'withdrawn', 'transferred', 'graduated']),
    temporarily_absent: new Set(['enrolled', 'withdrawn', 'transferred']),
    withdrawn: new Set(),
    transferred: new Set(),
    graduated: new Set()
};

const isClassroomCountedStatus = (status) => ACTIVE_CLASSROOM_STATUSES.has(status);
const canTransitionStudentStatus = (fromStatus, toStatus) => fromStatus === toStatus || STATUS_TRANSITIONS[fromStatus]?.has(toStatus);

/**
 * Sinh Mã ID Học sinh chuẩn số nguyên dương 8 chữ số theo Niên khóa `YY1YY2SSSS` (VD: `26270001` cho niên khóa `2026-2027`):
 * - 4 chữ số đầu (`YY1YY2`): Năm bắt đầu và năm kết thúc của niên khóa.
 * - 4 chữ số sau (`SSSS`): Số thứ tự định danh duy nhất tăng dần trong niên khóa tại trường, không trùng với học sinh cũ hay nhân sự.
 * - Kiểu số nguyên `Int32` (<= 2.147.483.647) tương thích 100% với máy chấm công Hikvision, ZKTeco, Ronald Jack...
 */
const generateStudentCode = async (date = new Date(), session = null, tenantId = null, schoolYear = '') => {
    const normalizedDate = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(normalizedDate.getTime())) {
        const error = new Error('Ngày nhập học không hợp lệ để tạo mã học sinh');
        error.statusCode = 422;
        throw error;
    }
    return generateNextStudentCodeBySchoolYear({
        tenantId,
        schoolYear,
        date: normalizedDate,
        session
    });
};

const runStudentTransaction = async (operation) =>
    runSafeTransaction(operation, 'MongoDB phải chạy Replica Set hoặc sharded cluster để cập nhật học sinh an toàn');

const serializeStudent = (student, role, mode = 'detail') => {
    const raw = typeof student.toObject === 'function' ? student.toObject() : student;
    const base = {
        _id: raw._id,
        studentCode: raw.studentCode || '',
        identityCode: raw.identityCode || '',
        fullName: raw.fullName,
        nickname: raw.nickname || '',
        birthDate: raw.birthDate,
        gender: raw.gender,
        classroomId: raw.classroomId,
        className: raw.className,
        currentClassroomId: raw.classroomId,
        currentClassName: raw.className,
        admissionDate: raw.admissionDate || raw.enrollmentDate,
        exitDate: raw.exitDate || null,
        status: raw.status,
        avatar: raw.avatar || '',
        attendanceCardId: raw.attendanceCardId || '',
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt
    };
    // Chế độ danh sách tổng quát (GET /api/students): Tuân thủ nguyên tắc tối thiểu hóa dữ liệu nhạy cảm
    // (Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định 356/2025/NĐ-CP) — KHÔNG trả chi tiết dị ứng hay SĐT người đón ra danh sách chung
    if (mode === 'list') {
        if (['admin', 'principal', 'teacher', 'hr'].includes(role)) {
            const firstParent = Array.isArray(raw.parents) && raw.parents.length > 0 ? raw.parents[0] : null;
            return {
                ...base,
                schoolYear: raw.schoolYear || '',
                hasAllergyAlert: hasRealAllergy(raw),
                hasDietaryAlert: hasRealDietaryRestriction(raw),
                healthDeclarations: resolveStudentHealthStatuses(raw),
                parentalConsented: Boolean(raw.parentalConsent?.consented),
                primaryParentName: firstParent?.fullName || raw.emergencyContact?.name || '',
                primaryParentPhone: firstParent?.phone || raw.emergencyContact?.phone || ''
            };
        }
        return base;
    }
    // Chế độ bảng điểm danh/đón trả trẻ tại lớp cụ thể (includePickupContext=true cho đúng lớp được phân quyền):
    // Trả mã dị nguyên/chế độ ăn rút gọn phục vụ cảnh báo an toàn bữa ăn tại lớp mà không lộ địa chỉ/bệnh án chi tiết.
    if (mode === 'attendance_list') {
        if (['admin', 'principal', 'teacher'].includes(role)) {
            const seenNames = new Set();
            const pickupCandidates = [];
            const pushCandidate = (name, relationship, phone) => {
                const clean = String(name || '').trim();
                if (!clean || seenNames.has(clean.toLowerCase())) return;
                seenNames.add(clean.toLowerCase());
                pickupCandidates.push({
                    fullName: clean,
                    relationship: relationship || '',
                    phone: phone || ''
                });
            };
            (raw.parents || []).forEach((p) => pushCandidate(p.fullName, p.relationship, p.phone));
            (raw.authorizedPickers || [])
                .filter((pk) => pk && pk.isActive !== false)
                .forEach((pk) => pushCandidate(pk.fullName, pk.relationship, pk.phone));

            const cleanAllergies = getEffectiveStudentAllergies(raw);
            return {
                ...base,
                allergies: cleanAllergies.map((a) => ({
                    allergen: a.allergen,
                    severity: a.severity || 'moderate',
                    ...(a.note ? { note: a.note } : {})
                })),
                dietaryRestrictions: Array.isArray(raw.dietaryRestrictions) ? raw.dietaryRestrictions : [],
                foodTexture: raw.foodTexture || 'regular',
                hasAllergyAlert: cleanAllergies.length > 0,
                hasDietaryAlert: hasRealDietaryRestriction(raw),
                healthDeclarations: resolveStudentHealthStatuses(raw),
                pickupCandidates: pickupCandidates.slice(0, 6)
            };
        }
        return base;
    }
    if (role === 'accountant') {
        const firstParent = Array.isArray(raw.parents) && raw.parents.length > 0 ? raw.parents[0] : null;
        return {
            ...base,
            schoolYear: raw.schoolYear || '',
            mealProvisionMode: raw.mealProvisionMode || 'school_kitchen',
            primaryParentName: firstParent?.fullName || raw.emergencyContact?.name || '',
            primaryParentPhone: firstParent?.phone || raw.emergencyContact?.phone || '',
            parents: (raw.parents || []).map((p) => ({
                fullName: p.fullName || '',
                relationship: p.relationship || '',
                phone: p.phone || '',
                email: p.email || ''
            }))
        };
    }
    if (role === 'hr') {
        return {
            ...base,
            schoolYear: raw.schoolYear || '',
            parentalConsent: raw.parentalConsent || { consented: false },
            statusHistory: (raw.statusHistory || []).map((h) => ({
                toStatus: h.toStatus,
                effectiveDate: h.effectiveDate,
                reason: h.reason
            }))
        };
    }
    const cleanAllergies = getEffectiveStudentAllergies(raw);
    const cleanDisease = getEffectiveStudentDisease(raw) || {};
    const cleanDietary = normalizeDietaryDeclaration(raw);
    const resolvedHealthStatuses = resolveStudentHealthStatuses(raw);
    if (role === 'parent') {
        return {
            ...base,
            address: raw.address || '',
            nationality: raw.nationality || '',
            ethnicity: raw.ethnicity || '',
            birthPlace: raw.birthPlace || '',
            schoolYear: raw.schoolYear || '',
            healthInsuranceCode: raw.healthInsuranceCode || '',
            bloodType: raw.bloodType || '',
            vaccinations: raw.vaccinations || [],
            growthRecords: raw.growthRecords || [],
            allergies: cleanAllergies,
            dietaryRestrictions: cleanDietary.dietaryRestrictions,
            dietaryNote: cleanDietary.dietaryNote,
            foodTexture: cleanDietary.foodTexture,
            healthDeclarations: resolvedHealthStatuses,
            parentalConsent: raw.parentalConsent || { consented: false },
            disease: cleanDisease,
            emergencyContact: raw.emergencyContact || {},
            authorizedPickers: (raw.authorizedPickers || []).map((item) => ({
                _id: item._id,
                fullName: item.fullName || '', phone: item.phone || '', relationship: item.relationship || '',
                photoURL: item.photoURL || '', vehicleType: item.vehicleType || '', vehiclePlate: item.vehiclePlate || '', isActive: item.isActive !== false
            })),
            notes: raw.notes || ''
        };
    }
    if (role === 'teacher') {
        return {
            ...base,
            parents: raw.parents || [],
            healthInsuranceCode: raw.healthInsuranceCode || '',
            bloodType: raw.bloodType || '',
            vaccinations: raw.vaccinations || [],
            growthRecords: raw.growthRecords || [],
            allergies: cleanAllergies,
            dietaryRestrictions: cleanDietary.dietaryRestrictions,
            dietaryNote: cleanDietary.dietaryNote,
            foodTexture: cleanDietary.foodTexture,
            healthDeclarations: resolvedHealthStatuses,
            parentalConsent: raw.parentalConsent || { consented: false },
            disease: cleanDisease, emergencyContact: raw.emergencyContact || {}, notes: raw.notes || '',
            authorizedPickers: (raw.authorizedPickers || []).filter((item) => item.isActive !== false).map((item) => ({
                fullName: item.fullName || '', phone: item.phone || '', relationship: item.relationship || '', photoURL: item.photoURL || '', vehicleType: item.vehicleType || '', vehiclePlate: item.vehiclePlate || ''
            }))
        };
    }
    return {
        ...base,
        address: raw.address || '', nationality: raw.nationality || '', ethnicity: raw.ethnicity || '', birthPlace: raw.birthPlace || '',
        healthInsuranceCode: raw.healthInsuranceCode || '', bloodType: raw.bloodType || '',
        vaccinations: raw.vaccinations || [], growthRecords: raw.growthRecords || [],
        notes: raw.notes || '', parents: raw.parents || [], authorizedPickers: raw.authorizedPickers || [], allergies: cleanAllergies,
        dietaryRestrictions: cleanDietary.dietaryRestrictions, dietaryNote: cleanDietary.dietaryNote, foodTexture: cleanDietary.foodTexture,
        healthDeclarations: resolvedHealthStatuses,
        parentalConsent: raw.parentalConsent || { consented: false },
        disease: cleanDisease, emergencyContact: raw.emergencyContact || {}, attendanceCardId: raw.attendanceCardId || '',
        faceProfileId: raw.faceProfileId || '', schoolYear: raw.schoolYear, statusHistory: raw.statusHistory || [],
        createdBy: raw.createdBy || null, updatedBy: raw.updatedBy || null
    };
};

module.exports = { STUDENT_STATUSES, isClassroomCountedStatus, canTransitionStudentStatus, generateStudentCode, runStudentTransaction, serializeStudent };
