'use strict';

/**
 * @fileoverview Dịch vụ Nghiệp vụ Hồ sơ Cá nhân & Đồng bộ Nhân sự (`personalProfileService`).
 *
 * Đảm nhận:
 * 1. Truy xuất trọn vẹn hồ sơ cá nhân của tài khoản đang đăng nhập (`User`), kết hợp thông tin công vụ,
 *    CCCD, hợp đồng, trình độ chuyên môn, ngân hàng từ `Employee`, lớp phụ trách (`Classroom`) và lịch sử
 *    phiếu lương cá nhân (`Payroll`) trong đúng phạm vi `tenantId`.
 * 2. Cho phép người dùng tự cập nhật các thông tin cá nhân/liên hệ/gia đình/tài khoản nhận lương của mình,
 *    đồng thời phân tách rõ các trường pháp lý do HR/Admin quản lý (`CCCD`, `BHXH`, `MST`, `Bằng cấp`)
 *    và đồng bộ nguyên tử (MongoDB Transaction) sang cả `User` lẫn `Employee`.
 */

const User = require('../models/zone1_system/User');
const AuditLog = require('../models/zone1_system/AuditLog');
const Employee = require('../models/zone2_hr/Employee');
const Payroll = require('../models/zone2_hr/Payroll');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const { buildTenantFilter } = require('./tenantFilterService');
const { checkStaffGlobalIdentityConflict } = require('./staffIdentityGuardService');
const { validateVietnamesePhoneStrict } = require('../utils/vietnamInputValidators');
const { runSafeTransaction } = require('../utils/safeTransaction');
const {
  getDepartmentLabel,
  normalizeDepartmentCode,
  normalizeEthnicity,
  normalizeIdCardIssuePlace,
  normalizeDegreeCode,
  normalizeFamilyRelationCode,
  normalizeBankCode
} = require('../constants/preschoolEnums');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+().\s-]{8,20}$/;
const ID_CARD_REGEX = /^[0-9A-Za-z]{8,15}$/;

const httpError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/**
 * Chuẩn hóa chuỗi ngày định dạng `YYYY-MM-DD` sang đối tượng `Date` (mốc 12:00 UTC tránh lệch múi giờ).
 *
 * @param {unknown} rawDate
 * @param {string} fieldLabel
 * @param {{ disallowFuture?: boolean }} [options]
 * @returns {Date | null}
 */
const parseOptionalIsoDate = (rawDate, fieldLabel, { disallowFuture = false } = {}) => {
  if (rawDate === null || rawDate === undefined || String(rawDate).trim() === '') {
    return null;
  }
  const str = String(rawDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw httpError(`${fieldLabel} phải theo định dạng YYYY-MM-DD`, 422);
  }
  const parsed = new Date(`${str}T12:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== str) {
    throw httpError(`${fieldLabel} không hợp lệ`, 422);
  }
  if (disallowFuture && parsed.getTime() > Date.now() + 24 * 3600 * 1000) {
    throw httpError(`${fieldLabel} không được lớn hơn ngày hiện tại`, 422);
  }
  return parsed;
};

/**
 * Chuẩn hóa thông tin gia đình & người liên hệ khẩn cấp.
 *
 * @param {object} rawFamily
 * @returns {object}
 */
const sanitizeFamilyInfo = (rawFamily = {}) => {
  const maritalRaw = String(rawFamily?.maritalStatus || '').trim();
  const maritalStatus = ['single', 'married', 'other'].includes(maritalRaw) ? maritalRaw : '';
  const spousePhone = String(rawFamily?.spousePhone || '').trim().slice(0, 20);
  const emergencyPhone = String(rawFamily?.emergencyContactPhone || '').trim().slice(0, 20);

  if (spousePhone && !PHONE_REGEX.test(spousePhone)) {
    throw httpError('Số điện thoại vợ/chồng không hợp lệ', 422);
  }
  if (emergencyPhone && !PHONE_REGEX.test(emergencyPhone)) {
    throw httpError('Số điện thoại người liên hệ khẩn cấp không hợp lệ', 422);
  }

  const rawChildren = Number(rawFamily?.childrenCount ?? 0);
  const childrenCount = Number.isFinite(rawChildren)
    ? Math.max(0, Math.min(20, Math.round(rawChildren)))
    : 0;

  return {
    maritalStatus,
    spouseName: String(rawFamily?.spouseName || '').trim().slice(0, 120),
    spousePhone,
    childrenCount,
    emergencyContactName: String(rawFamily?.emergencyContactName || '').trim().slice(0, 120),
    emergencyContactRelation: normalizeFamilyRelationCode(rawFamily?.emergencyContactRelation),
    emergencyContactPhone: emergencyPhone,
    familyNote: String(rawFamily?.familyNote || '').trim().slice(0, 500)
  };
};

/**
 * Lấy toàn bộ dữ liệu Hồ sơ cá nhân, Công vụ HR, Lớp phụ trách & Lịch sử lương của tài khoản hiện tại.
 *
 * @param {import('express').Request} req
 * @returns {Promise<object>}
 */
const getMyPersonalProfile = async (req) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: false });
  const userId = req.user?._id;
  if (!userId) {
    throw httpError('Phiên đăng nhập không hợp lệ', 401);
  }

  // Bước 1: Tải song song User, Hồ sơ Nhân sự (Employee) và Lớp phụ trách để khử N+1
  const [userDoc, employeeDoc, assignedClassrooms] = await Promise.all([
    User.findOne({ _id: userId, ...tenantFilter })
      .select('-passwordHash')
      .lean(),
    req.user.role !== 'parent'
      ? Employee.findOne({ userId, ...tenantFilter })
          .populate({ path: 'departmentId', match: tenantFilter, select: 'name code tenantId' })
          .lean()
      : Promise.resolve(null),
    req.user.role !== 'parent'
      ? Classroom.find({
          $or: [{ homeroomTeacherId: userId }, { 'teachers.teacherId': userId }],
          ...tenantFilter
        })
          .select('name fullName ageGroup campus schoolYear statistics')
          .lean()
      : Promise.resolve([])
  ]);

  if (!userDoc) {
    throw httpError('Không tìm thấy tài khoản người dùng trong phạm vi trường này', 404);
  }

  // Bước 2: Tải 12 kỳ lương gần nhất (chỉ lấy phiếu đã xác nhận hoặc đã chi trả) hoặc danh sách con nếu là Phụ huynh
  const [recentPayrolls, linkedChildren] = await Promise.all([
    employeeDoc?._id
      ? Payroll.find({
          employeeId: employeeDoc._id,
          status: { $in: ['confirmed', 'paid'] },
          ...tenantFilter
        })
          .sort({ year: -1, month: -1 })
          .limit(12)
          .lean()
      : Promise.resolve([]),
    userDoc.role === 'parent' && Array.isArray(userDoc.parentInfo?.studentIds) && userDoc.parentInfo.studentIds.length > 0
      ? Student.find({ _id: { $in: userDoc.parentInfo.studentIds }, ...tenantFilter })
          .select('fullName studentCode birthDate gender classroomId status')
          .populate({ path: 'classroomId', match: tenantFilter, select: 'name fullName campus' })
          .lean()
      : Promise.resolve([])
  ]);

  const uProfile = userDoc.profile || {};
  const uFamily = uProfile.familyInfo || {};
  const eFamily = employeeDoc?.familyInfo || {};

  // Bước 3: Hợp nhất thông tin để luôn hiển thị đầy đủ kể cả khi Admin trường chưa tạo bản ghi Employee
  const mergedPersonal = {
    fullName: employeeDoc?.fullName || uProfile.fullName || userDoc.username,
    avatarUrl: employeeDoc?.avatarUrl || uProfile.avatar || '',
    gender: employeeDoc?.gender || uProfile.gender || '',
    birthDate: employeeDoc?.birthDate || uProfile.birthDate || null,
    phone: employeeDoc?.phone || uProfile.phone || '',
    email: employeeDoc?.email || uProfile.email || '',
    address: employeeDoc?.address || uProfile.address || '',
    hometown: employeeDoc?.hometown || uProfile.hometown || '',
    ethnicity: employeeDoc?.ethnicity || uProfile.ethnicity || 'Kinh',
    idCard: employeeDoc?.idCard || uProfile.idCard || '',
    idCardIssueDate: employeeDoc?.idCardIssueDate || uProfile.idCardIssueDate || null,
    idCardIssuePlace: employeeDoc?.idCardIssuePlace || uProfile.idCardIssuePlace || '',
    taxCode: employeeDoc?.taxCode || '',
    socialInsuranceNumber: employeeDoc?.socialInsuranceNumber || '',
    familyInfo: {
      maritalStatus: eFamily.maritalStatus || uFamily.maritalStatus || '',
      spouseName: eFamily.spouseName || uFamily.spouseName || '',
      spousePhone: eFamily.spousePhone || uFamily.spousePhone || '',
      childrenCount: eFamily.childrenCount ?? uFamily.childrenCount ?? 0,
      emergencyContactName: eFamily.emergencyContactName || uFamily.emergencyContactName || '',
      emergencyContactRelation: eFamily.emergencyContactRelation || uFamily.emergencyContactRelation || '',
      emergencyContactPhone: eFamily.emergencyContactPhone || uFamily.emergencyContactPhone || '',
      familyNote: eFamily.familyNote || uFamily.familyNote || ''
    }
  };

  const canSelfEditLegalHrFields = ['admin', 'hr'].includes(userDoc.role);

  return {
    user: {
      _id: userDoc._id,
      username: userDoc.username,
      role: userDoc.role,
      status: userDoc.status,
      lastLogin: userDoc.lastLogin,
      createdAt: userDoc.createdAt,
      profile: userDoc.profile,
      employeeInfo: {
        ...(userDoc.employeeInfo || {}),
        ...(employeeDoc
          ? {
              employeeId: employeeDoc.employeeCode,
              position: employeeDoc.position,
              campus: employeeDoc.campus,
              departmentName: employeeDoc.departmentId?.name || employeeDoc.departmentName || ''
            }
          : {})
      }
    },
    personal: mergedPersonal,
    employee: employeeDoc
      ? {
          _id: employeeDoc._id,
          employeeCode: employeeDoc.employeeCode,
          campus: employeeDoc.campus || 'Cơ sở chính',
          departmentCode: normalizeDepartmentCode(
            employeeDoc.departmentCode || employeeDoc.departmentName,
            employeeDoc.position
          ),
          departmentName:
            employeeDoc.departmentId?.name ||
            employeeDoc.departmentName ||
            getDepartmentLabel(employeeDoc.departmentCode, employeeDoc.position),
          position: employeeDoc.position,
          payrollRole: employeeDoc.payrollRole,
          status: employeeDoc.status,
          startDate: employeeDoc.startDate,
          contractType: employeeDoc.contractType,
          contractNumber: employeeDoc.contractNumber || '',
          contractSignedDate: employeeDoc.contractSignedDate,
          contractStartDate: employeeDoc.contractStartDate,
          endDate: employeeDoc.endDate,
          qualification: employeeDoc.qualification || {
            degree: '',
            major: '',
            institution: '',
            graduationYear: null,
            pedagogicalCert: '',
            certificatesNote: ''
          },
          healthCheck: employeeDoc.healthCheck || null,
          mediaAttachments: employeeDoc.mediaAttachments || [],
          salarySummary: {
            baseSalary: Number(employeeDoc.salaryConfig?.baseSalary || 0),
            standardWorkDays: Number(employeeDoc.salaryConfig?.standardWorkDays || 26),
            positionAllowance: Number(employeeDoc.salaryConfig?.positionAllowance || 0),
            lunchAllowance: Number(employeeDoc.salaryConfig?.lunchAllowance || 0),
            bankAccount: {
              bankName: employeeDoc.salaryConfig?.bankAccount?.bankName || '',
              accountNumber: employeeDoc.salaryConfig?.bankAccount?.accountNumber || '',
              accountHolder: employeeDoc.salaryConfig?.bankAccount?.accountHolder || ''
            }
          }
        }
      : null,
    assignedClassrooms: assignedClassrooms || [],
    linkedChildren: linkedChildren || [],
    recentPayrolls: recentPayrolls || [],
    permissions: {
      canSelfEditLegalHrFields
    }
  };
};

/**
 * Cập nhật thông tin Hồ sơ cá nhân của tài khoản đang đăng nhập và đồng bộ sang `Employee` (nếu đã liên kết).
 *
 * @param {import('express').Request} req
 * @param {object} payload
 * @returns {Promise<object>}
 */
const updateMyPersonalProfile = async (req, payload = {}) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: false });
  const tenantId = req.tenantId || req.user?.tenantId || null;
  const userId = req.user?._id;
  if (!userId) {
    throw httpError('Phiên đăng nhập không hợp lệ', 401);
  }

  const cleanFullName = String(payload.fullName || '').trim();
  if (cleanFullName.length < 2 || cleanFullName.length > 120) {
    throw httpError('Họ và tên hiển thị phải từ 2 đến 120 ký tự', 422);
  }

  let cleanPhone = String(payload.phone || '').trim();
  if (cleanPhone) {
    const selfPhoneCheck = validateVietnamesePhoneStrict(cleanPhone, { fieldLabel: 'Số điện thoại di động' });
    if (!selfPhoneCheck.valid) {
      throw httpError(selfPhoneCheck.message, 422);
    }
    cleanPhone = selfPhoneCheck.cleaned;
  }

  const cleanEmail = String(payload.email || '').trim().toLowerCase();
  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    throw httpError('Địa chỉ Email không đúng định dạng', 422);
  }

  const rawGender = String(payload.gender || '').trim();
  if (rawGender && !['male', 'female', 'other'].includes(rawGender)) {
    throw httpError('Giới tính không hợp lệ', 422);
  }

  const parsedBirthDate = parseOptionalIsoDate(payload.birthDate, 'Ngày tháng năm sinh', {
    disallowFuture: true
  });
  const cleanAddress = String(payload.address || '').trim().slice(0, 300);
  const cleanHometown = String(payload.hometown || '').trim().slice(0, 200);
  const cleanEthnicity = normalizeEthnicity(payload.ethnicity);
  const cleanFamily = sanitizeFamilyInfo(payload.familyInfo || {});

  await runSafeTransaction(async (session) => {
    const sessionOpt = session ? { session } : undefined;
    const user = await User.findOne({ _id: userId, ...tenantFilter }).session(session);
    if (!user || user.status !== 'active') {
      throw httpError('Tài khoản không tồn tại hoặc đã tạm ngưng hoạt động', 403);
    }

    const employee =
      user.role !== 'parent'
        ? await Employee.findOne({ userId: user._id, ...tenantFilter }).session(session)
        : null;

    if (cleanEmail || (user.role !== 'parent' && cleanPhone)) {
      const selfIdentityConflict = await checkStaffGlobalIdentityConflict({
        tenantFilter,
        email: cleanEmail,
        staffPhone: user.role !== 'parent' ? cleanPhone : '',
        excludeUserId: user._id,
        excludeEmployeeId: employee?._id || null,
        session
      });
      if (selfIdentityConflict.hasConflict) {
        throw httpError(selfIdentityConflict.message, 409);
      }
    }

    const canEditLegal = ['admin', 'hr'].includes(user.role);

    // Các trường pháp lý (CCCD, Ngày cấp, Nơi cấp, BHXH, MST, Bằng cấp): chỉ Admin trường hoặc HR mới tự ghi đè trực tiếp
    let nextIdCard = employee?.idCard || user.profile?.idCard || '';
    let nextIdCardIssueDate = employee?.idCardIssueDate || user.profile?.idCardIssueDate || null;
    let nextIdCardIssuePlace = employee?.idCardIssuePlace || user.profile?.idCardIssuePlace || '';

    if (canEditLegal) {
      if (Object.hasOwn(payload, 'idCard')) {
        const cleanId = String(payload.idCard || '').trim();
        if (cleanId && !ID_CARD_REGEX.test(cleanId)) {
          throw httpError('Số CCCD / Định danh cá nhân phải từ 8 đến 15 ký tự chữ hoặc số', 422);
        }
        nextIdCard = cleanId;
      }
      if (Object.hasOwn(payload, 'idCardIssueDate')) {
        nextIdCardIssueDate = parseOptionalIsoDate(payload.idCardIssueDate, 'Ngày cấp CCCD', {
          disallowFuture: true
        });
      }
      if (Object.hasOwn(payload, 'idCardIssuePlace')) {
        nextIdCardIssuePlace = normalizeIdCardIssuePlace(payload.idCardIssuePlace);
      }
    }

    // Bước 1: Cập nhật User.profile
    user.profile = {
      ...(user.profile?.toObject ? user.profile.toObject() : user.profile || {}),
      fullName: cleanFullName,
      gender: rawGender,
      birthDate: parsedBirthDate,
      phone: cleanPhone,
      email: cleanEmail,
      address: cleanAddress,
      hometown: cleanHometown,
      ethnicity: cleanEthnicity,
      idCard: nextIdCard,
      idCardIssueDate: nextIdCardIssueDate,
      idCardIssuePlace: nextIdCardIssuePlace,
      familyInfo: cleanFamily
    };
    await user.save(sessionOpt);

    // Bước 2: Đồng bộ sang hồ sơ Nhân sự (Employee) nếu tài khoản đã gắn mã nhân viên
    if (employee) {
      employee.fullName = cleanFullName;
      employee.gender = rawGender || null;
      employee.birthDate = parsedBirthDate;
      employee.phone = cleanPhone;
      employee.email = cleanEmail;
      employee.address = cleanAddress;
      employee.hometown = cleanHometown;
      employee.ethnicity = cleanEthnicity;
      employee.familyInfo = cleanFamily;

      if (canEditLegal) {
        employee.idCard = nextIdCard;
        employee.idCardIssueDate = nextIdCardIssueDate;
        employee.idCardIssuePlace = nextIdCardIssuePlace;
        if (Object.hasOwn(payload, 'taxCode')) {
          employee.taxCode = String(payload.taxCode || '').trim().slice(0, 30);
        }
        if (Object.hasOwn(payload, 'socialInsuranceNumber')) {
          employee.socialInsuranceNumber = String(payload.socialInsuranceNumber || '').trim().slice(0, 30);
        }
        if (payload.qualification && typeof payload.qualification === 'object') {
          const gradYr = Number(payload.qualification.graduationYear);
          const existingQual = employee.qualification?.toObject?.() || employee.qualification || {};
          employee.qualification = {
            ...existingQual,
            degree: normalizeDegreeCode(payload.qualification.degree),
            major: String(payload.qualification.major || '').trim().slice(0, 120),
            graduationYear:
              Number.isInteger(gradYr) && gradYr >= 1960 && gradYr <= 2100 ? gradYr : undefined
          };
        }
      }

      if (payload.bankAccount && typeof payload.bankAccount === 'object') {
        employee.salaryConfig = employee.salaryConfig || { baseSalary: 0, standardWorkDays: 26 };
        employee.salaryConfig.bankAccount = {
          bankName: normalizeBankCode(payload.bankAccount.bankName),
          accountNumber: String(payload.bankAccount.accountNumber || '').trim().replace(/\s+/g, '').slice(0, 40),
          accountHolder: String(payload.bankAccount.accountHolder || '').trim().toUpperCase().slice(0, 120)
        };
      }

      await employee.save(sessionOpt);
    }

    // Bước 3: Ghi AuditLog cách ly theo tenantId
    await AuditLog.create(
      [
        {
          ...(tenantId ? { tenantId } : {}),
          actorId: user._id,
          actorUsername: user.username,
          action: 'SELF_PROFILE_UPDATED',
          targetType: 'User',
          targetId: user._id,
          after: {
            fullName: cleanFullName,
            phone: cleanPhone,
            email: cleanEmail,
            hasEmergencyContact: Boolean(cleanFamily.emergencyContactPhone)
          }
        }
      ],
      sessionOpt
    );
  });

  return getMyPersonalProfile(req);
};

module.exports = {
  getMyPersonalProfile,
  updateMyPersonalProfile
};

