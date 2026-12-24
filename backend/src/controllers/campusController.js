'use strict';
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');

/**
 * @fileoverview Bộ điều khiển quản lý Danh sách & Cấu hình Phân hiệu / Cơ sở (Campuses)
 * trong phạm vi một trường (`tenantId`).
 *
 * Phân tách rõ ranh giới quyền hạn:
 * - **SuperAdmin (`PlatformAdmin`)**: Quản lý định danh cấp Trường (`name`, `code`, `organizationCode`, `status`,
 *   `enabledModules`, `quotas`) và Cấu hình chung toàn chuỗi.
 * - **Admin từng trường (`role: 'admin'`)**: Chỉ quản lý cấu hình vận hành của các Phân hiệu / Cơ sở trực thuộc
 *   trường mình (`address`, `phone`, `managerName`, `openTime`, `closeTime`, `maxClassrooms`, `notes`, `isActive`)
 *   trong phạm vi hạn mức `maxCampuses` được cấp.
 */

const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const AuditLog = require('../models/zone1_system/AuditLog');
const Employee = require('../models/zone2_hr/Employee');
const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
  ALL_ENABLED_MODULES,
  sanitizeEnabledModules,
  getSystemSettings
} = require('../services/superAdminControlService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { countActiveCampuses } = require('../services/campusLockService');
const {
  getReqCampusContext,
  assertCampusWriteAccess,
  recordMatchesCampus
} = require('../services/campusScopeService');
const { hashPassword } = require('../utils/passwordHash');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');
const {
  normalizeLoginUsername,
  normalizeAccountEmail,
  checkAccountIdentityConflict
} = require('../services/accountIdentityService');
const { generateNextPersonCode } = require('../services/personCodeService');

const CAMPUS_CODE_REGEX = /^[A-Z0-9_-]{2,20}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Kiểm tra số điện thoại / Hotline văn phòng hợp lệ (hỗ trợ di động 09xx/+84, cố định 024/028 và tổng đài 1900/1800).
 */
const isValidCampusPhoneOrHotline = (rawPhone) => {
  const val = String(rawPhone || '').trim();
  if (!val) return true;
  if (!/^[0-9+().\s-]{6,30}$/.test(val)) return false;
  const digits = val.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
};

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeCampusCode = (rawCode, fallbackName = '') => {
  if (rawCode && String(rawCode).trim()) {
    const explicit = String(rawCode).trim().toUpperCase().replace(/\s+/g, '-');
    return explicit.length === 1 ? `CS-${explicit}` : explicit;
  }
  const slug = String(fallbackName || 'CS')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16)
    .replace(/-+$/g, '');
  if (!slug) return 'CS-CHINH';
  return slug.length < 2 ? `CS-${slug}` : slug;
};

const ensureMainCampusPresent = (campuses = [], defaults = {}) => {
  const list = Array.isArray(campuses) ? [...campuses] : [];
  const hasMain = list.some(
    (c) =>
      String(c.code || '').toUpperCase() === 'CS-CHINH' ||
      String(c.name || '').trim().toLowerCase() === 'cơ sở chính'
  );
  if (!hasMain) {
    list.unshift({
      code: 'CS-CHINH',
      name: 'Cơ sở chính',
      address: '',
      phone: '',
      managerName: '',
      openTime: defaults.openTime || '07:00',
      closeTime: defaults.closeTime || '17:00',
      maxClassrooms: 20,
      notes: '',
      isActive: true
    });
  }
  return list;
};

/**
 * Lấy thông tin định danh trường (chỉ đọc) + hạn mức + danh sách toàn bộ Phân hiệu / Cơ sở kèm thống kê lớp & học sinh.
 */
const listCampuses = async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId;
    const tenantFilter = buildTenantFilter(req);

    const [settings, tenant, classroomGroups, staffGroups] = await Promise.all([
      getSystemSettings(),
      tenantId ? Tenant.findById(tenantId).lean() : Promise.resolve(null),
      Classroom.aggregate([
        { $match: { ...tenantFilter, status: 'active' } },
        {
          $group: {
            _id: {
              $cond: [
                { $or: [{ $eq: ['$campus', null] }, { $eq: ['$campus', ''] }] },
                'Cơ sở chính',
                '$campus'
              ]
            },
            classroomIds: { $push: '$_id' },
            classCount: { $sum: 1 },
            totalCapacity: { $sum: { $ifNull: ['$maxSize', { $ifNull: ['$capacity', 30] }] } }
          }
        }
      ]),
      Employee.aggregate([
        { $match: { ...tenantFilter, status: { $in: ['active', 'on_leave'] } } },
        {
          $group: {
            _id: {
              $cond: [
                { $or: [{ $eq: ['$campus', null] }, { $eq: ['$campus', ''] }] },
                'Cơ sở chính',
                '$campus'
              ]
            },
            staffCount: { $sum: 1 }
          }
        }
      ])
    ]);

    const defaultOpen = settings.preschoolStandards?.standardCheckInTime || '07:00';
    const defaultClose = settings.preschoolStandards?.standardCheckOutTime || '16:30';

    const allClassIds = classroomGroups.flatMap((g) => g.classroomIds);
    const studentCountsByClass = allClassIds.length
      ? await Student.aggregate([
          {
            $match: {
              ...tenantFilter,
              classroomId: { $in: allClassIds },
              status: { $in: ['enrolled', 'temporarily_absent'] }
            }
          },
          { $group: { _id: '$classroomId', count: { $sum: 1 } } }
        ])
      : [];

    const studentMap = new Map(studentCountsByClass.map((s) => [String(s._id), s.count]));
    const statsByCampusName = new Map();
    for (const grp of classroomGroups) {
      const name = String(grp._id || 'Cơ sở chính').trim() || 'Cơ sở chính';
      const key = name.toLowerCase();
      const studentCount = grp.classroomIds.reduce((sum, cid) => sum + (studentMap.get(String(cid)) || 0), 0);
      const prev = statsByCampusName.get(key);
      if (prev) {
        prev.classCount += grp.classCount;
        prev.studentCount += studentCount;
        prev.totalCapacity += grp.totalCapacity || 0;
      } else {
        statsByCampusName.set(key, {
          name,
          classCount: grp.classCount,
          studentCount,
          totalCapacity: grp.totalCapacity || 0
        });
      }
    }

    const staffByCampusName = new Map();
    for (const sg of staffGroups) {
      const sName = String(sg._id || 'Cơ sở chính').trim().toLowerCase();
      staffByCampusName.set(sName, (staffByCampusName.get(sName) || 0) + (sg.staffCount || 0));
    }

    const declaredCampuses = ensureMainCampusPresent(tenant?.campuses || [], {
      openTime: defaultOpen,
      closeTime: defaultClose
    });

    const leaderIds = [
      ...new Set(
        declaredCampuses
          .flatMap((c) => [c.campusAdminUserId, c.vicePrincipalUserId])
          .filter(Boolean)
          .map(String)
      )
    ];
    const leaderUsers = leaderIds.length
      ? await User.find({ _id: { $in: leaderIds }, ...tenantFilter })
          .select('_id username role status profile.fullName profile.phone employeeInfo.position')
          .lean()
      : [];
    const leaderById = new Map(
      leaderUsers.map((u) => [
        String(u._id),
        {
          _id: String(u._id),
          username: u.username,
          fullName: u.profile?.fullName || u.username,
          phone: u.profile?.phone || '',
          status: u.status
        }
      ])
    );

    const campusCtx = getReqCampusContext(req);
    const mergedCampusesAll = declaredCampuses.map((c) => {
      const lowerName = String(c.name || '').trim().toLowerCase();
      const isMain = String(c.code || '').toUpperCase() === 'CS-CHINH';
      const stat = statsByCampusName.get(lowerName) || (isMain ? statsByCampusName.get('cơ sở chính') : null);
      const staffCount = staffByCampusName.get(lowerName) ?? (isMain ? (staffByCampusName.get('cơ sở chính') || 0) : 0);
      const campusAdmin = c.campusAdminUserId ? leaderById.get(String(c.campusAdminUserId)) || null : null;
      const vicePrincipal = c.vicePrincipalUserId ? leaderById.get(String(c.vicePrincipalUserId)) || null : null;
      return {
        _id: c._id || null,
        code: c.code || normalizeCampusCode('', c.name),
        name: c.name,
        address: c.address || '',
        phone: c.phone || '',
        managerName: c.managerName || vicePrincipal?.fullName || campusAdmin?.fullName || '',
        openTime: c.openTime || defaultOpen,
        closeTime: c.closeTime || defaultClose,
        maxClassrooms: c.maxClassrooms || 20,
        maxStudents: c.maxStudents || null,
        maxStaff: c.maxStaff || null,
        campusAdminUserId: c.campusAdminUserId ? String(c.campusAdminUserId) : null,
        vicePrincipalUserId: c.vicePrincipalUserId ? String(c.vicePrincipalUserId) : null,
        campusAdmin,
        vicePrincipal,
        notes: c.notes || '',
        isActive: c.isActive !== false,
        platformLocked: Boolean(c.platformLocked),
        platformLockReason: c.platformLockReason || '',
        classCount: stat?.classCount || 0,
        studentCount: stat?.studentCount || 0,
        staffCount,
        totalCapacity: stat?.totalCapacity || 0
      };
    });

    const mergedCampuses = campusCtx.isBranchLocked
      ? mergedCampusesAll.filter((c) => recordMatchesCampus(campusCtx.targetCampus, c.name, c.code))
      : mergedCampusesAll;

    const quotas = {
      maxCampuses: tenant?.quotas?.maxCampuses || settings.preschoolStandards?.defaultMaxCampusesPerSchool || 10,
      maxStudents: tenant?.quotas?.maxStudents || settings.preschoolStandards?.defaultMaxStudentsPerSchool || 800,
      maxStaff: tenant?.quotas?.maxStaff || 200
    };
    const enabledModules = tenant?.config?.moduleGateConfigured
      ? sanitizeEnabledModules(tenant.enabledModules)
      : [...ALL_ENABLED_MODULES];

    const savedSchoolSettings = tenant?.config?.schoolSettings || {};
    const schoolSettings = {
      schoolYear: savedSchoolSettings.schoolYear || settings.preschoolStandards?.defaultSchoolYear || '2026-2027',
      hotline: savedSchoolSettings.hotline || '',
      headquartersAddress: savedSchoolSettings.headquartersAddress || mergedCampuses[0]?.address || '',
      standardCheckInTime: savedSchoolSettings.standardCheckInTime || defaultOpen,
      standardCheckOutTime: savedSchoolSettings.standardCheckOutTime || defaultClose,
      lateGraceMinutes: Number.isInteger(savedSchoolSettings.lateGraceMinutes) ? savedSchoolSettings.lateGraceMinutes : 15,
      mealCancelCutoffTime: savedSchoolSettings.mealCancelCutoffTime || '08:00',
      requirePickupQrVerification: savedSchoolSettings.requirePickupQrVerification !== false,
      allowParentOnlineLeave: savedSchoolSettings.allowParentOnlineLeave !== false,
      internalAnnouncementFooter: savedSchoolSettings.internalAnnouncementFooter || ''
    };

    return res.json({
      success: true,
      data: {
        school: tenant
          ? {
              _id: tenant._id,
              code: tenant.code,
              name: tenant.name,
              organizationCode: tenant.organizationCode || '',
              contactEmail: tenant.contactEmail || '',
              status: tenant.status,
              enabledModules,
              quotas,
              schoolSettings
            }
          : {
              _id: null,
              code: 'DEFAULT',
              name: 'Hệ thống Kindexa',
              organizationCode: '',
              contactEmail: '',
              status: 'active',
              enabledModules: [...ALL_ENABLED_MODULES],
              quotas,
              schoolSettings
            },
        systemStandards: settings.preschoolStandards,
        campuses: mergedCampuses,
        campusContext: {
          campusScope: campusCtx.campusScope,
          isBranchLocked: campusCtx.isBranchLocked,
          isMainCampus: campusCtx.isMainCampus,
          isCampusAdmin: campusCtx.isCampusAdmin,
          campusCode: campusCtx.campusCode,
          campusName: campusCtx.campusName
        }
      }
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi tải danh sách phân hiệu:', err);
    return res.status(500).json({ success: false, message: 'Không thể tải thông tin trường và phân hiệu' });
  }
};

/**
 * Thêm mới một Phân hiệu / Cơ sở trực thuộc trường:
 * CHỈ Quản trị Hệ thống (Super Admin nền tảng tại `/multi-school` hoặc phiên hỗ trợ kỹ thuật) mới được tạo Phân hiệu.
 */
const createCampus = async (req, res) => {
  try {
    if (!req.isVendorSupport) {
      return res.status(403).json({
        success: false,
        code: 'SUPERADMIN_ONLY_CAMPUS_PROVISIONING',
        message: 'Chỉ Quản trị Hệ thống (Super Admin) mới có quyền khởi tạo Phân hiệu mới cho trường.'
      });
    }
    const tenantId = req.tenantId || req.user?.tenantId;
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Chức năng phân hiệu yêu cầu ngữ cảnh trường học xác định' });
    }

    const settings = await getSystemSettings();
    const defaultOpen = settings.preschoolStandards?.standardCheckInTime || '07:00';
    const defaultClose = settings.preschoolStandards?.standardCheckOutTime || '16:30';

    const name = String(req.body?.name || '').trim();
    const address = String(req.body?.address || '').trim().slice(0, 300);
    const phone = String(req.body?.phone || '').trim().slice(0, 20);
    const managerName = String(req.body?.managerName || '').trim().slice(0, 120);
    const openTime = req.body?.openTime ? String(req.body.openTime).trim() : defaultOpen;
    const closeTime = req.body?.closeTime ? String(req.body.closeTime).trim() : defaultClose;
    const maxClassrooms = req.body?.maxClassrooms != null ? Number(req.body.maxClassrooms) : 20;
    const notes = String(req.body?.notes || '').trim().slice(0, 500);

    if (!name || name.length > 120) {
      return res.status(422).json({ success: false, message: 'Vui lòng nhập tên phân hiệu / cơ sở (tối đa 120 ký tự)' });
    }
    if (phone && !isValidCampusPhoneOrHotline(phone)) {
      return res.status(422).json({ success: false, message: 'Số điện thoại phân hiệu không hợp lệ (chỉ gồm chữ số, khoảng trắng, +, -, () từ 6–15 chữ số)' });
    }
    if (!TIME_HHMM_REGEX.test(openTime) || !TIME_HHMM_REGEX.test(closeTime)) {
      return res.status(422).json({ success: false, message: 'Giờ mở/đóng cửa phân hiệu phải đúng định dạng HH:MM (VD: 07:00)' });
    }
    if (!Number.isInteger(maxClassrooms) || maxClassrooms < 1 || maxClassrooms > 200) {
      return res.status(422).json({ success: false, message: 'Số lớp tối đa dự kiến của phân hiệu phải từ 1 đến 200' });
    }

    let code = normalizeCampusCode(req.body?.code, name);
    if (!CAMPUS_CODE_REGEX.test(code)) {
      return res.status(422).json({ success: false, message: 'Mã phân hiệu chỉ gồm chữ in hoa, số, gạch nối/dưới (2–20 ký tự)' });
    }

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return res.status(404).json({ success: false, message: 'Không tìm thấy thông tin trường học' });

    tenant.campuses = ensureMainCampusPresent(tenant.campuses, { openTime: defaultOpen, closeTime: defaultClose });

    const maxAllowedCampuses = tenant.quotas?.maxCampuses || settings.preschoolStandards?.defaultMaxCampusesPerSchool || 1;
    if (tenant.campuses.length >= maxAllowedCampuses) {
      if (req.user?.isVendorSupport && req.body?.autoExpandQuota === true && tenant.campuses.length < 100) {
        const currentQuotas = tenant.quotas?.toObject?.() || tenant.quotas || {};
        tenant.quotas = {
          ...currentQuotas,
          maxCampuses: tenant.campuses.length + 1
        };
      } else {
        return res.status(403).json({
          success: false,
          code: 'QUOTA_EXCEEDED',
          message:
            maxAllowedCampuses <= 1
              ? 'Quản trị viên của trường chỉ quản lý duy nhất đơn vị trường học của mình (không tách nhiều cơ sở trong cùng một trường). Nếu cần mở thêm trường mới, vui lòng liên hệ Quản trị Nền tảng (SuperAdmin) để cấp phép đơn vị trường độc lập.'
              : `Trường đã đạt giới hạn tối đa ${maxAllowedCampuses} đơn vị theo cấu hình cấp phép. Vui lòng liên hệ Quản trị Nền tảng để điều chỉnh.`
        });
      }
    }

    const nameDup = tenant.campuses.find(
      (c) => String(c.name || '').trim().toLowerCase() === name.toLowerCase()
    );
    if (nameDup) {
      return res.status(409).json({ success: false, message: `Phân hiệu "${name}" đã tồn tại trong trường` });
    }

    if (!req.body?.code) {
      let suffix = 2;
      while (tenant.campuses.some((c) => String(c.code || '').toUpperCase() === code)) {
        const base = normalizeCampusCode('', name).slice(0, 13).replace(/-+$/g, '');
        code = `${base}-${suffix}`;
        suffix += 1;
      }
    } else if (tenant.campuses.some((c) => String(c.code || '').toUpperCase() === code)) {
      return res.status(409).json({ success: false, message: `Mã phân hiệu "${code}" đã tồn tại trong trường` });
    }

    const createdCampus = {
      code,
      name,
      address,
      phone,
      managerName,
      openTime,
      closeTime,
      maxClassrooms,
      notes,
      isActive: true
    };
    tenant.campuses.push(createdCampus);
    await tenant.save();

    await AuditLog.create({
      tenantId,
      actorId: req.user._id,
      actorUsername: req.user.username,
      action: 'CAMPUS_CONFIG_UPDATED',
      targetType: 'Campus',
      targetId: tenant._id,
      before: {},
      after: createdCampus,
      reason: req.supportReason ? `Thêm phân hiệu ${name} [Hỗ trợ kỹ thuật: ${req.supportReason}]` : `Thêm phân hiệu ${name}`
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: `Đã thêm phân hiệu "${name}" thành công`,
      data: createdCampus
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi thêm phân hiệu:', err);
    return res.status(500).json({ success: false, message: 'Không thể thêm phân hiệu mới' });
  }
};

/**
 * Cập nhật cấu hình vận hành của Phân hiệu (địa chỉ, SĐT, người phụ trách, giờ đón-trả, quy mô lớp, trạng thái).
 */
const updateCampus = async (req, res) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId;
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Thiếu ngữ cảnh trường học' });
    }

    const targetCode = String(req.params.campusCode || '').trim().toUpperCase();
    const campusCtx = getReqCampusContext(req);
    if (campusCtx.isBranchLocked) {
      try {
        assertCampusWriteAccess(req, targetCode);
      } catch (scopeErr) {
        return res.status(scopeErr.statusCode || 403).json({
          success: false,
          code: scopeErr.code,
          message: scopeErr.message
        });
      }
      if (
        req.body?.isActive !== undefined ||
        req.body?.campusAdminUserId !== undefined ||
        req.body?.vicePrincipalUserId !== undefined ||
        req.body?.newCampusAdmin ||
        req.body?.newVicePrincipal
      ) {
        return res.status(403).json({
          success: false,
          code: 'HQ_ADMIN_REQUIRED',
          message: 'Chỉ Quản trị viên Cơ sở chính mới có quyền bật/tắt trạng thái hoặc bổ nhiệm lãnh đạo phân hiệu.'
        });
      }
    }

    const nextName = String(req.body?.name || '').trim();
    const address = String(req.body?.address ?? '').trim().slice(0, 300);
    const phone = String(req.body?.phone ?? '').trim().slice(0, 20);
    const managerName = String(req.body?.managerName ?? '').trim().slice(0, 120);
    const openTime = req.body?.openTime !== undefined ? String(req.body.openTime).trim() : undefined;
    const closeTime = req.body?.closeTime !== undefined ? String(req.body.closeTime).trim() : undefined;
    const maxClassrooms = req.body?.maxClassrooms !== undefined ? Number(req.body.maxClassrooms) : undefined;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim().slice(0, 500) : undefined;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined;

    if (!nextName || nextName.length > 120) {
      return res.status(422).json({ success: false, message: 'Tên phân hiệu không hợp lệ' });
    }
    if (phone && !isValidCampusPhoneOrHotline(phone)) {
      return res.status(422).json({ success: false, message: 'Số điện thoại / Hotline phân hiệu không hợp lệ (cần từ 6–15 chữ số, không chứa chữ cái)' });
    }
    if (openTime !== undefined && !TIME_HHMM_REGEX.test(openTime)) {
      return res.status(422).json({ success: false, message: 'Giờ mở cửa phân hiệu phải đúng định dạng HH:MM' });
    }
    if (closeTime !== undefined && !TIME_HHMM_REGEX.test(closeTime)) {
      return res.status(422).json({ success: false, message: 'Giờ đóng cửa phân hiệu phải đúng định dạng HH:MM' });
    }
    if (maxClassrooms !== undefined && (!Number.isInteger(maxClassrooms) || maxClassrooms < 1 || maxClassrooms > 200)) {
      return res.status(422).json({ success: false, message: 'Số lớp tối đa của phân hiệu phải từ 1 đến 200' });
    }

    const updatedCampus = await runSafeTransaction(async (session) => {
      const tenant = await Tenant.findById(tenantId).session(session);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      tenant.campuses = ensureMainCampusPresent(tenant.campuses);
      let idx = tenant.campuses.findIndex((c) => String(c.code || '').toUpperCase() === targetCode);

      if (idx === -1) {
        const distinctClassCampuses = await Classroom.distinct('campus', { tenantId }).session(session);
        const matchedClassCampus = distinctClassCampuses.find(
          (cName) => cName && normalizeCampusCode('', cName) === targetCode
        );
        if (!matchedClassCampus) {
          throw Object.assign(new Error('Không tìm thấy phân hiệu cần cập nhật'), { statusCode: 404 });
        }
        tenant.campuses.push({
          code: targetCode,
          name: String(matchedClassCampus).trim(),
          address: '',
          phone: '',
          managerName: '',
          openTime: '07:00',
          closeTime: '17:00',
          maxClassrooms: 20,
          notes: '',
          isActive: true
        });
        idx = tenant.campuses.length - 1;
      }

      const nameConflict = tenant.campuses.some(
        (c, i) => i !== idx && String(c.name || '').trim().toLowerCase() === nextName.toLowerCase()
      );
      if (nameConflict) {
        throw Object.assign(new Error(`Tên phân hiệu "${nextName}" đã tồn tại`), { statusCode: 409 });
      }

      const previousName = tenant.campuses[idx].name;
      const wasActive = tenant.campuses[idx].isActive !== false;
      const isMainCampus =
        Boolean(tenant.campuses[idx].isPrimary) ||
        String(tenant.campuses[idx].code || '').toUpperCase() === 'CS-CHINH' ||
        String(previousName || '').trim().toLowerCase() === 'cơ sở chính';

      if (isActive !== undefined && isActive !== wasActive) {
        if (!isActive) {
          // Bước 1: Chặn tạm ngưng phân hiệu chính hoặc phân hiệu đang hoạt động cuối cùng của trường
          if (isMainCampus) {
            throw Object.assign(
              new Error('Không thể tạm ngưng hoạt động Cơ sở chính mặc định của trường.'),
              { statusCode: 409 }
            );
          }
          if (countActiveCampuses(tenant) <= 1) {
            throw Object.assign(
              new Error('Không thể tạm ngưng phân hiệu đang hoạt động cuối cùng của trường.'),
              { statusCode: 409 }
            );
          }

          // Bước 2: Chặn tạm ngưng nếu phân hiệu còn lớp hoạt động, học sinh đang theo học, nhân sự chưa nghỉ việc hoặc máy chấm công đang bật
          const exactOldRegex = { $regex: `^${escapeRegex(previousName)}$`, $options: 'i' };
          const campusOrMatch = [{ campusCode: targetCode }, { campus: exactOldRegex }];
          const campusClasses = await Classroom.find({ tenantId, $or: campusOrMatch })
            .select('_id status')
            .session(session)
            .lean();
          const activeClassCount = campusClasses.filter((c) => c.status === 'active').length;
          const campusClassIds = campusClasses.map((c) => c._id);
          const activeStudentCount = campusClassIds.length > 0
            ? await Student.countDocuments({
                tenantId,
                classroomId: { $in: campusClassIds },
                status: { $in: ['enrolled', 'temporarily_absent', 'pending_admission'] }
              }).session(session)
            : 0;
          const activeEmployeeCount = await Employee.countDocuments({
            tenantId,
            status: { $ne: 'resigned' },
            $or: campusOrMatch
          }).session(session);
          const enabledDeviceCount = await TimekeepingDevice.countDocuments({
            tenantId,
            enabled: true,
            $or: campusOrMatch
          }).session(session);

          if (
            activeClassCount > 0 ||
            activeStudentCount > 0 ||
            activeEmployeeCount > 0 ||
            enabledDeviceCount > 0
          ) {
            throw Object.assign(
              new Error(
                `Không thể tạm ngưng phân hiệu "${previousName}" khi đang còn dữ liệu vận hành (${activeClassCount} lớp học hoạt động, ${activeStudentCount} học sinh đang theo học, ${activeEmployeeCount} nhân sự đang làm việc, ${enabledDeviceCount} thiết bị chấm công đang bật). Vui lòng điều chuyển hoặc đóng trước khi tạm ngưng.`
              ),
              { statusCode: 409 }
            );
          }
        } else {
          // NOTE: Phân hiệu do Quản trị Tổng khóa thì Admin trường không tự bật lại được.
          if (tenant.campuses[idx].platformLocked) {
            throw Object.assign(
              new Error(`Phân hiệu "${tenant.campuses[idx].name}" đang bị Quản trị hệ thống khóa. Vui lòng liên hệ Quản trị hệ thống để mở khóa.`),
              { statusCode: 403 }
            );
          }
          // Bật lại phân hiệu đang ngưng không được vượt hạn mức phân hiệu đang hoạt động do SuperAdmin cấp.
          const maxAllowed = tenant.quotas?.maxCampuses || 1;
          if (countActiveCampuses(tenant) + 1 > maxAllowed) {
            throw Object.assign(
              new Error(`Trường đã dùng đủ ${maxAllowed}/${maxAllowed} phân hiệu được cấp. Vui lòng liên hệ Quản trị hệ thống để nâng hạn mức.`),
              { statusCode: 409 }
            );
          }
        }
        tenant.campuses[idx].isActive = isActive;
      }

      tenant.campuses[idx].name = campusCtx.isBranchLocked ? previousName : nextName;
      tenant.campuses[idx].code = targetCode;
      tenant.campuses[idx].address = address;
      tenant.campuses[idx].phone = phone;
      tenant.campuses[idx].managerName = managerName;
      if (openTime !== undefined) tenant.campuses[idx].openTime = openTime;
      if (closeTime !== undefined) tenant.campuses[idx].closeTime = closeTime;
      if (!campusCtx.isBranchLocked && maxClassrooms !== undefined) tenant.campuses[idx].maxClassrooms = maxClassrooms;
      if (notes !== undefined) tenant.campuses[idx].notes = notes;

      const effectiveCampusName = tenant.campuses[idx].name;
      const sessionOpt = session ? { session } : undefined;

      // Bước 2.5: Gắn hoặc khởi tạo nhanh tài khoản Admin Phân hiệu & Phó phụ trách Phân hiệu (dành cho Admin Cơ sở chính)
      const provisionOrAssignCampusLeader = async ({
        existingUserId,
        newAccountPayload,
        leaderKind // 'campus_admin' | 'vice_principal'
      }) => {
        const isCampusAdminRole = leaderKind === 'campus_admin';
        const assignedRole = isCampusAdminRole ? 'admin' : 'principal';
        const assignedPosition = isCampusAdminRole ? 'office_admin' : 'vice_principal';
        const assignedDeptCode = isCampusAdminRole ? 'ADMIN_HR' : 'BOARD_OF_DIRECTORS';
        const assignedDeptName = isCampusAdminRole ? 'Hành chính - Nhân sự' : 'Ban Giám hiệu';
        const assignedScope = isMainCampus && isCampusAdminRole ? 'all' : 'campus';

        if (newAccountPayload && typeof newAccountPayload === 'object' && newAccountPayload.username) {
          const {
            validatePasswordPolicy,
            generateSecureTemporaryPassword
          } = require('../utils/passwordPolicy');
          const cleanUname = normalizeLoginUsername(newAccountPayload.username);
          const manualPass = typeof newAccountPayload.password === 'string' ? newAccountPayload.password.trim() : '';
          const cleanPass = manualPass || generateSecureTemporaryPassword(12);
          const cleanFull = String(newAccountPayload.fullName || '').trim();
          const cleanMail = normalizeAccountEmail(newAccountPayload.email);
          const cleanPhone = String(newAccountPayload.phone || '').trim();

          if (!cleanUname || cleanUname.length < 3) {
            throw Object.assign(new Error('Tên đăng nhập người phụ trách phải từ 3 ký tự trở lên'), { statusCode: 422 });
          }
          const campusPwdCheck = validatePasswordPolicy(cleanPass, {
            username: cleanUname,
            email: cleanMail
          });
          if (!campusPwdCheck.isValid) {
            throw Object.assign(new Error(campusPwdCheck.message), { statusCode: 422 });
          }
          if (!cleanFull) {
            throw Object.assign(new Error('Vui lòng nhập họ tên người phụ trách phân hiệu'), { statusCode: 422 });
          }

          const conflict = await checkAccountIdentityConflict({
            tenantFilter: { tenantId },
            username: cleanUname,
            email: cleanMail,
            session
          });
          if (conflict.hasConflict) {
            throw Object.assign(new Error(conflict.message), { statusCode: 409, code: conflict.code });
          }

          const passwordHash = await hashPassword(cleanPass);
          const empCode = await generateNextPersonCode({ tenantId, session });
          const [createdUser] = await User.create([{
            tenantId,
            username: cleanUname,
            passwordHash,
            role: assignedRole,
            campusScope: assignedScope,
            status: 'active',
            profile: {
              fullName: cleanFull,
              phone: cleanPhone,
              email: cleanMail
            },
            employeeInfo: {
              employeeId: empCode,
              position: assignedPosition,
              departmentCode: assignedDeptCode,
              campus: effectiveCampusName,
              campusCode: targetCode
            },
            handoverSlip: {
              issuedAt: new Date(),
              issuedBy: req.user._id,
              issuedByName: req.user.profile?.fullName || req.user.username || 'Admin Cơ sở chính',
              issueType: 'new_account',
              encryptedPassword: encryptHandoverPassword(tenantId, cleanPass),
              deliveredAt: null,
              deliveredByName: '',
              passwordChangedByUser: false
            }
          }], sessionOpt || {});

          await Employee.create([{
            tenantId,
            userId: createdUser._id,
            employeeCode: empCode,
            fullName: cleanFull,
            phone: cleanPhone,
            email: cleanMail,
            campus: effectiveCampusName,
            campusCode: targetCode,
            departmentCode: assignedDeptCode,
            departmentName: assignedDeptName,
            position: assignedPosition,
            payrollRole: isCampusAdminRole ? 'principal' : 'principal',
            status: 'active',
            salaryConfig: { baseSalary: 0, positionAllowance: 0, lunchAllowance: 0 }
          }], sessionOpt || {});

          return createdUser._id;
        }

        if (existingUserId === undefined) return undefined;
        if (!existingUserId) return null;
        if (!User.db.base.isValidObjectId(existingUserId)) {
          throw Object.assign(new Error('ID tài khoản người phụ trách không hợp lệ'), { statusCode: 422 });
        }

        const existingUser = await User.findOne({ _id: existingUserId, tenantId, role: { $ne: 'parent' } }).session(session);
        if (!existingUser) {
          throw Object.assign(new Error('Không tìm thấy tài khoản nhân sự để bổ nhiệm phụ trách phân hiệu'), { statusCode: 404 });
        }
        if (leaderKind === 'vice_principal' && existingUser.role === 'principal') {
          const existingEmp = await Employee.findOne({ tenantId, userId: existingUser._id })
            .select('position')
            .session(session)
            .lean();
          const currentPos = existingEmp?.position || existingUser.employeeInfo?.position || 'principal';
          const wasAlreadyThisCampusVP =
            String(tenant.campuses[idx].vicePrincipalUserId || '') === String(existingUser._id);
          if (currentPos === 'principal' && !wasAlreadyThisCampusVP) {
            throw Object.assign(
              new Error(
                `Tài khoản @${existingUser.username} đang giữ chức danh Hiệu trưởng toàn trường (đã mặc định điều hành mọi cơ sở). Hệ thống chặn tự động hạ chức xuống Phó Hiệu trưởng cơ sở.`
              ),
              { statusCode: 409 }
            );
          }
        }
        existingUser.role = assignedRole;
        existingUser.campusScope = assignedScope;
        existingUser.set('employeeInfo.position', assignedPosition);
        existingUser.set('employeeInfo.campus', effectiveCampusName);
        existingUser.set('employeeInfo.campusCode', targetCode);
        existingUser.authVersion = (existingUser.authVersion || 0) + 1;
        await existingUser.save(sessionOpt);

        await Employee.updateOne(
          { tenantId, userId: existingUser._id },
          {
            $set: {
              campus: effectiveCampusName,
              campusCode: targetCode,
              position: assignedPosition
            }
          },
          sessionOpt
        );

        return existingUser._id;
      };

      if (!campusCtx.isBranchLocked) {
        const nextCampusAdminId = await provisionOrAssignCampusLeader({
          existingUserId: req.body?.campusAdminUserId,
          newAccountPayload: req.body?.newCampusAdmin,
          leaderKind: 'campus_admin'
        });
        if (nextCampusAdminId !== undefined) {
          tenant.campuses[idx].campusAdminUserId = nextCampusAdminId;
        }

        const nextViceId = await provisionOrAssignCampusLeader({
          existingUserId: req.body?.vicePrincipalUserId,
          newAccountPayload: req.body?.newVicePrincipal,
          leaderKind: 'vice_principal'
        });
        if (nextViceId !== undefined) {
          tenant.campuses[idx].vicePrincipalUserId = nextViceId;
        }
      }

      await tenant.save(sessionOpt);

      // Bước 3: Đồng bộ tên phân hiệu mới và chuẩn hóa campusCode sang Classroom, Employee, TimekeepingDevice, User trong cùng Transaction
      if (!campusCtx.isBranchLocked && previousName && previousName !== nextName) {
        const exactOldRegex = { $regex: `^${escapeRegex(previousName)}$`, $options: 'i' };
        const campusMatchFilter = isMainCampus
          ? {
              tenantId,
              $or: [
                { campusCode: targetCode },
                { campus: exactOldRegex },
                { campus: '' },
                { campus: null },
                { campus: { $exists: false } }
              ]
            }
          : {
              tenantId,
              $or: [{ campusCode: targetCode }, { campus: exactOldRegex }]
            };
        const deviceCampusMatchFilter = isMainCampus
          ? {
              tenantId,
              $or: [
                { campus: exactOldRegex },
                { campus: '' },
                { campus: null },
                { campus: { $exists: false } }
              ]
            }
          : {
              tenantId,
              campus: exactOldRegex
            };
        const userCampusMatchFilter = isMainCampus
          ? {
              tenantId,
              role: { $ne: 'parent' },
              $or: [
                { 'employeeInfo.campusCode': targetCode },
                { 'employeeInfo.campus': exactOldRegex },
                { 'employeeInfo.campus': '' },
                { 'employeeInfo.campus': null },
                { 'employeeInfo.campus': { $exists: false } }
              ]
            }
          : {
              tenantId,
              role: { $ne: 'parent' },
              $or: [
                { 'employeeInfo.campusCode': targetCode },
                { 'employeeInfo.campus': exactOldRegex }
              ]
            };

        await Classroom.updateMany(
          campusMatchFilter,
          { $set: { campus: nextName, campusCode: targetCode } },
          sessionOpt
        );
        await Employee.updateMany(
          campusMatchFilter,
          { $set: { campus: nextName, campusCode: targetCode } },
          sessionOpt
        );
        await TimekeepingDevice.updateMany(
          deviceCampusMatchFilter,
          { $set: { campus: nextName } },
          sessionOpt
        );
        await User.updateMany(
          userCampusMatchFilter,
          { $set: { 'employeeInfo.campus': nextName, 'employeeInfo.campusCode': targetCode } },
          sessionOpt
        );
      }

      return tenant.campuses[idx];
    });

    await AuditLog.create({
      tenantId,
      actorId: req.user._id,
      actorUsername: req.user.username,
      action: 'CAMPUS_CONFIG_UPDATED',
      targetType: 'Campus',
      targetId: tenantId,
      before: { code: targetCode },
      after: updatedCampus,
      reason: req.supportReason ? `Cập nhật phân hiệu ${updatedCampus?.name || targetCode} [Hỗ trợ kỹ thuật: ${req.supportReason}]` : `Cập nhật phân hiệu ${updatedCampus?.name || targetCode}`
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'Đã cập nhật cấu hình phân hiệu thành công',
      data: updatedCampus
    });
  } catch (err) {
    // NOTE: Chỉ ghi log lỗi hệ thống; lỗi nghiệp vụ (có statusCode) đã trả rõ cho người dùng.
    if (!err.statusCode) logUnexpectedControllerError('Lỗi cập nhật phân hiệu:', err);
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Không thể cập nhật phân hiệu' });
  }
};

/**
 * Cho phép Admin từng trường (`role: 'admin'`) cập nhật Cài đặt Hệ thống Vận hành nội bộ của Trường & Phân hiệu
 * (`schoolSettings`, `contactEmail`), trong khi vẫn khóa chặt các trường cấp phép nền tảng (`code`, `name`,
 * `organizationCode`, `status`, `enabledModules`, `quotas`) chỉ thuộc thẩm quyền SuperAdmin.
 */
const updateCurrentSchoolInfo = async (req, res) => {
  try {
    const campusCtx = getReqCampusContext(req);
    if (campusCtx.isBranchLocked) {
      return res.status(403).json({
        success: false,
        code: 'HQ_ADMIN_REQUIRED',
        message: 'Tài khoản Admin Phân hiệu không có quyền sửa cài đặt hệ thống gốc toàn trường.'
      });
    }
    const tenantId = req.tenantId || req.user?.tenantId;
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Thiếu ngữ cảnh trường học để lưu cài đặt' });
    }

    const body = req.body || {};
    const forbiddenLicensingKeys = ['code', 'name', 'organizationCode', 'status', 'enabledModules', 'quotas'];
    const attemptedLockedKey = forbiddenLicensingKeys.find((k) => body[k] !== undefined);
    if (attemptedLockedKey) {
      return res.status(403).json({
        success: false,
        code: 'SCHOOL_IDENTITY_LOCKED',
        message: 'Thông tin cấp phép của trường (Mã trường, Tên pháp lý, Gói phân hệ, Hạn mức Quota) do Quản trị Nền tảng (SuperAdmin) quản lý. Quản trị viên của trường chỉ chỉnh sửa cài đặt vận hành nội bộ của nhà trường.'
      });
    }

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn vị trường học' });
    }

    const settings = await getSystemSettings();
    const rawSettings = body.schoolSettings && typeof body.schoolSettings === 'object' ? body.schoolSettings : body;
    const prevSettings = tenant.config?.schoolSettings || {};
    const nextSettings = {
      schoolYear: prevSettings.schoolYear || settings.preschoolStandards?.defaultSchoolYear || '2026-2027',
      hotline: prevSettings.hotline || '',
      headquartersAddress: prevSettings.headquartersAddress || '',
      standardCheckInTime: prevSettings.standardCheckInTime || settings.preschoolStandards?.standardCheckInTime || '07:00',
      standardCheckOutTime: prevSettings.standardCheckOutTime || settings.preschoolStandards?.standardCheckOutTime || '16:30',
      lateGraceMinutes: Number.isInteger(prevSettings.lateGraceMinutes) ? prevSettings.lateGraceMinutes : 15,
      mealCancelCutoffTime: prevSettings.mealCancelCutoffTime || '08:00',
      requirePickupQrVerification: prevSettings.requirePickupQrVerification !== false,
      allowParentOnlineLeave: prevSettings.allowParentOnlineLeave !== false,
      internalAnnouncementFooter: prevSettings.internalAnnouncementFooter || ''
    };

    if (body.contactEmail !== undefined || rawSettings.contactEmail !== undefined) {
      const cleanEmail = String(body.contactEmail ?? rawSettings.contactEmail ?? '').trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(422).json({ success: false, message: 'Email liên hệ văn phòng trường không đúng định dạng' });
      }
      tenant.contactEmail = cleanEmail;
    }

    if (rawSettings.schoolYear !== undefined) {
      const sy = String(rawSettings.schoolYear || '').trim();
      if (!/^\d{4}-\d{4}$/.test(sy)) {
        return res.status(422).json({ success: false, message: 'Năm học áp dụng phải theo định dạng YYYY-YYYY (VD: 2026-2027)' });
      }
      nextSettings.schoolYear = sy;
    }

    if (rawSettings.hotline !== undefined) {
      const cleanHotline = String(rawSettings.hotline || '').trim().slice(0, 30);
      if (cleanHotline && !isValidCampusPhoneOrHotline(cleanHotline)) {
        return res.status(422).json({
          success: false,
          message: 'Điện thoại / Hotline văn phòng không hợp lệ (chỉ nhập chữ số, khoảng trắng hoặc +, -, () từ 6–15 chữ số)'
        });
      }
      nextSettings.hotline = cleanHotline;
    }

    if (rawSettings.headquartersAddress !== undefined) {
      nextSettings.headquartersAddress = String(rawSettings.headquartersAddress || '').trim().slice(0, 300);
    }

    if (rawSettings.standardCheckInTime !== undefined) {
      const t = String(rawSettings.standardCheckInTime || '').trim();
      if (!TIME_HHMM_REGEX.test(t)) {
        return res.status(422).json({ success: false, message: 'Giờ đón trẻ chuẩn của trường phải theo định dạng HH:MM' });
      }
      nextSettings.standardCheckInTime = t;
    }

    if (rawSettings.standardCheckOutTime !== undefined) {
      const t = String(rawSettings.standardCheckOutTime || '').trim();
      if (!TIME_HHMM_REGEX.test(t)) {
        return res.status(422).json({ success: false, message: 'Giờ trả trẻ chuẩn của trường phải theo định dạng HH:MM' });
      }
      nextSettings.standardCheckOutTime = t;
    }

    if (rawSettings.lateGraceMinutes !== undefined) {
      const mins = Number(rawSettings.lateGraceMinutes);
      if (!Number.isInteger(mins) || mins < 0 || mins > 120) {
        return res.status(422).json({ success: false, message: 'Ngưỡng phút tính đi muộn phải là số nguyên từ 0 đến 120 phút' });
      }
      nextSettings.lateGraceMinutes = mins;
    }

    if (rawSettings.mealCancelCutoffTime !== undefined) {
      const t = String(rawSettings.mealCancelCutoffTime || '').trim();
      if (!TIME_HHMM_REGEX.test(t)) {
        return res.status(422).json({ success: false, message: 'Giờ chốt báo nghỉ cắt suất ăn phải theo định dạng HH:MM (VD: 08:00)' });
      }
      nextSettings.mealCancelCutoffTime = t;
    }

    if (rawSettings.requirePickupQrVerification !== undefined) {
      nextSettings.requirePickupQrVerification = Boolean(rawSettings.requirePickupQrVerification);
    }

    if (rawSettings.allowParentOnlineLeave !== undefined) {
      nextSettings.allowParentOnlineLeave = Boolean(rawSettings.allowParentOnlineLeave);
    }

    if (rawSettings.internalAnnouncementFooter !== undefined) {
      nextSettings.internalAnnouncementFooter = String(rawSettings.internalAnnouncementFooter || '').trim().slice(0, 300);
    }

    tenant.config = {
      ...(tenant.config || {}),
      schoolSettings: nextSettings
    };
    tenant.markModified('config');
    await tenant.save();

    if (req.user?._id) {
      await AuditLog.create({
        tenantId: tenant._id,
        actorId: req.user._id,
        actorUsername: req.user.username || 'admin',
        actorRole: req.user.role || 'admin',
        action: 'SCHOOL_SYSTEM_SETTINGS_UPDATED',
        targetType: 'Tenant',
        targetId: tenant._id,
        before: prevSettings,
        after: nextSettings,
        reason: 'Cập nhật cài đặt vận hành nội bộ của nhà trường'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Đã lưu cài đặt vận hành của nhà trường thành công',
      data: {
        contactEmail: tenant.contactEmail,
        schoolSettings: nextSettings
      }
    });
  } catch (err) {
    logUnexpectedControllerError('Lỗi cập nhật cài đặt hệ thống trường:', err);
    return res.status(500).json({ success: false, message: 'Không thể lưu cài đặt hệ thống của trường' });
  }
};

/**
 * Xóa vĩnh viễn phân hiệu chỉ khi hoàn toàn chưa từng phát sinh lớp học, nhân sự hoặc thiết bị chấm công
 * (kể cả dữ liệu lịch sử đã lưu trữ / đã nghỉ việc).
 */
const deleteCampus = async (req, res) => {
  try {
    if (!req.isVendorSupport) {
      return res.status(403).json({
        success: false,
        code: 'SUPERADMIN_ONLY_CAMPUS_PROVISIONING',
        message: 'Chỉ Quản trị Hệ thống (Super Admin) mới có quyền xóa Phân hiệu của trường.'
      });
    }
    const tenantId = req.tenantId || req.user?.tenantId;
    if (!tenantId) return res.status(400).json({ success: false, message: 'Thiếu ngữ cảnh trường học' });

    const targetCode = String(req.params.campusCode || '').trim().toUpperCase();
    if (targetCode === 'CS-CHINH') {
      return res.status(422).json({ success: false, message: 'Không thể xóa Cơ sở chính mặc định của trường' });
    }

    const { tenantDocId, targetName } = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenant = await Tenant.findById(tenantId).session(session);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      const target = (tenant.campuses || []).find((c) => String(c.code || '').toUpperCase() === targetCode);
      if (target?.isPrimary || String(target?.name || '').trim().toLowerCase() === 'cơ sở chính') {
        throw Object.assign(new Error('Không thể xóa Cơ sở chính mặc định của trường'), { statusCode: 409 });
      }

      let resolvedName = target?.name || '';
      if (!resolvedName) {
        const distinctClassCampuses = await Classroom.distinct('campus', { tenantId }).session(session);
        resolvedName = distinctClassCampuses.find((cName) => cName && normalizeCampusCode('', cName) === targetCode) || '';
      }
      if (!resolvedName) {
        throw Object.assign(new Error('Không tìm thấy phân hiệu cần xóa'), { statusCode: 404 });
      }

      const campusRegex = { $regex: `^${escapeRegex(resolvedName)}$`, $options: 'i' };
      const campusOrMatch = [{ campusCode: targetCode }, { campus: campusRegex }];

      // Bước 1: Đếm cả dữ liệu đang hoạt động lẫn dữ liệu lịch sử (lớp đã lưu trữ, nhân sự đã nghỉ việc)
      const activeClasses = await Classroom.countDocuments({
        tenantId,
        status: 'active',
        $or: campusOrMatch
      }).session(session);
      const archivedClasses = await Classroom.countDocuments({
        tenantId,
        status: { $ne: 'active' },
        $or: campusOrMatch
      }).session(session);
      const activeStaffCount = await Employee.countDocuments({
        tenantId,
        status: { $ne: 'resigned' },
        $or: campusOrMatch
      }).session(session);
      const resignedStaffCount = await Employee.countDocuments({
        tenantId,
        status: 'resigned',
        $or: campusOrMatch
      }).session(session);
      const deviceCount = await TimekeepingDevice.countDocuments({
        tenantId,
        $or: campusOrMatch
      }).session(session);

      if (activeClasses > 0 || activeStaffCount > 0 || deviceCount > 0) {
        throw Object.assign(
          new Error(
            `Phân hiệu "${resolvedName}" đang có liên kết dữ liệu (${activeClasses} lớp học, ${activeStaffCount} nhân sự, ${deviceCount} thiết bị chấm công). Vui lòng điều chuyển sang cơ sở khác trước khi xóa.`
          ),
          { statusCode: 409 }
        );
      }

      // Bước 2: Nếu đã từng có dữ liệu lịch sử gắn với phân hiệu thì chặn xóa cứng và hướng dẫn tạm ngưng hoạt động
      if (archivedClasses > 0 || resignedStaffCount > 0) {
        throw Object.assign(
          new Error(
            `Phân hiệu "${resolvedName}" đã từng có dữ liệu lịch sử gắn kèm (${archivedClasses} lớp học đã lưu trữ, ${resignedStaffCount} nhân sự đã nghỉ việc). Để bảo toàn tham chiếu lịch sử, vui lòng chuyển sang Tạm ngưng hoạt động (isActive: false) thay vì xóa vĩnh viễn.`
          ),
          { statusCode: 409 }
        );
      }

      if (target) {
        tenant.campuses = (tenant.campuses || []).filter((c) => String(c.code || '').toUpperCase() !== targetCode);
        await tenant.save(sessionOpt);
      }

      return { tenantDocId: tenant._id, targetName: resolvedName };
    });

    await AuditLog.create({
      tenantId,
      actorId: req.user._id,
      actorUsername: req.user.username,
      action: 'CAMPUS_CONFIG_UPDATED',
      targetType: 'Campus',
      targetId: tenantDocId,
      before: { code: targetCode, name: targetName },
      after: {},
      reason: req.supportReason ? `Xóa phân hiệu ${targetName} [Hỗ trợ kỹ thuật: ${req.supportReason}]` : `Xóa phân hiệu ${targetName}`
    }).catch(() => {});

    return res.json({
      success: true,
      message: `Đã xóa phân hiệu "${targetName}"`
    });
  } catch (err) {
    if (!err.statusCode) logUnexpectedControllerError('Lỗi xóa phân hiệu:', err);
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Không thể xóa phân hiệu' });
  }
};

module.exports = {
  listCampuses,
  createCampus,
  updateCampus,
  updateCurrentSchoolInfo,
  deleteCampus
};
