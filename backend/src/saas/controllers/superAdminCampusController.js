'use strict';

/**
 * @fileoverview SuperAdmin quản lý trọn vòng đời Phân hiệu của từng trường:
 * - Xem danh sách phân hiệu kèm quy mô sử dụng (Lớp, Học sinh, Nhân sự, Người đứng đầu).
 * - Khởi tạo Phân hiệu mới (`POST /schools/:id/campuses`) — CHỈ SuperAdmin có quyền này.
 * - Cập nhật thông tin & Hạn mức riêng từng Phân hiệu (`PUT /schools/:id/campuses/:campusId`).
 * - Khóa / Mở khóa Phân hiệu (`PATCH /schools/:id/campuses/:campusId/lock`).
 * - Xóa Phân hiệu trống chưa từng phát sinh dữ liệu (`DELETE /schools/:id/campuses/:campusId`).
 */

const mongoose = require('mongoose');
const Tenant = require('../../models/zone1_system/Tenant');
const User = require('../../models/zone1_system/User');
const Employee = require('../../models/zone2_hr/Employee');
const Classroom = require('../../models/zone3_school/Classroom');
const TimekeepingDevice = require('../../models/zone2_hr/TimekeepingDevice');
const PlatformAuditLog = require('../../models/zone1_system/PlatformAuditLog');
const { invalidatePlatformDashboardCache, getSystemSettings } = require('../../services/superAdminControlService');
const { listCampusesWithUsage, applyCampusPlatformLock } = require('../../services/campusLockService');
const { runSafeTransaction } = require('../../utils/safeTransaction');

const isValidId = (value) => mongoose.Types.ObjectId.isValid(String(value || ''));
const CAMPUS_CODE_REGEX = /^[A-Z0-9_-]{2,20}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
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
    .slice(0, 16);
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
      maxStudents: null,
      maxStaff: null,
      notes: '',
      isActive: true
    });
  }
  return list;
};

const parseOptionalPositiveInt = (raw, fieldLabel, maxVal) => {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '' || Number(raw) === 0) return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > maxVal) {
    throw Object.assign(
      new Error(`${fieldLabel} của phân hiệu phải là số nguyên từ 1 đến ${maxVal} (hoặc để trống dùng chung hạn mức trường)`),
      { statusCode: 422 }
    );
  }
  return num;
};

/**
 * Kiểm tra tổng hạn mức riêng của các phân hiệu không vượt tổng hạn mức chung của Trường.
 */
const assertPerCampusQuotasWithinSchool = (campuses, schoolQuotas = {}) => {
  const schoolMaxStudents = schoolQuotas?.maxStudents || 800;
  const schoolMaxStaff = schoolQuotas?.maxStaff || 200;

  const totalExplicitStudents = (campuses || [])
    .filter((c) => c.isActive !== false && !c.platformLocked && Number.isInteger(c.maxStudents) && c.maxStudents > 0)
    .reduce((sum, c) => sum + c.maxStudents, 0);
  if (totalExplicitStudents > schoolMaxStudents) {
    throw Object.assign(
      new Error(
        `Tổng hạn mức học sinh của các phân hiệu (${totalExplicitStudents} HS) vượt quá hạn mức toàn trường (${schoolMaxStudents} HS).`
      ),
      { statusCode: 422, code: 'CAMPUS_QUOTA_SUM_EXCEEDED' }
    );
  }

  const totalExplicitStaff = (campuses || [])
    .filter((c) => c.isActive !== false && !c.platformLocked && Number.isInteger(c.maxStaff) && c.maxStaff > 0)
    .reduce((sum, c) => sum + c.maxStaff, 0);
  if (totalExplicitStaff > schoolMaxStaff) {
    throw Object.assign(
      new Error(
        `Tổng hạn mức nhân sự của các phân hiệu (${totalExplicitStaff} NS) vượt quá hạn mức toàn trường (${schoolMaxStaff} NS).`
      ),
      { statusCode: 422, code: 'CAMPUS_QUOTA_SUM_EXCEEDED' }
    );
  }
};

/**
 * GET /api/multi-school/schools/:id/campuses
 */
const listSchoolCampusesBySuperAdmin = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
    }
    const tenant = await Tenant.findById(req.params.id).select('code name campuses quotas').lean();
    if (!tenant) return res.status(404).json({ success: false, message: 'Không tìm thấy trường học' });

    const data = await listCampusesWithUsage(tenant);
    return res.json({ success: true, data: { schoolCode: tenant.code, schoolName: tenant.name, ...data } });
  } catch {
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách phân hiệu của trường' });
  }
};

/**
 * POST /api/multi-school/schools/:id/campuses
 * Chỉ SuperAdmin mới có quyền khởi tạo Phân hiệu mới cho trường.
 */
const createSchoolCampusBySuperAdmin = async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
  }

  try {
    const settings = await getSystemSettings();
    const defaultOpen = settings.preschoolStandards?.standardCheckInTime || '07:00';
    const defaultClose = settings.preschoolStandards?.standardCheckOutTime || '16:30';
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const name = String(body.name || '').trim();
    if (!name || name.length > 120) {
      return res.status(422).json({ success: false, message: 'Vui lòng nhập tên phân hiệu (tối đa 120 ký tự)' });
    }
    const address = String(body.address || '').trim().slice(0, 300);
    const phone = String(body.phone || '').trim().slice(0, 20);
    const managerName = String(body.managerName || '').trim().slice(0, 120);
    const openTime = body.openTime ? String(body.openTime).trim() : defaultOpen;
    const closeTime = body.closeTime ? String(body.closeTime).trim() : defaultClose;
    const maxClassrooms = body.maxClassrooms != null && body.maxClassrooms !== '' ? Number(body.maxClassrooms) : 20;
    const maxStudents = parseOptionalPositiveInt(body.maxStudents, 'Hạn mức học sinh', 20000) ?? null;
    const maxStaff = parseOptionalPositiveInt(body.maxStaff, 'Hạn mức nhân sự', 5000) ?? null;
    const notes = String(body.notes || '').trim().slice(0, 500);

    if (!TIME_HHMM_REGEX.test(openTime) || !TIME_HHMM_REGEX.test(closeTime)) {
      return res.status(422).json({ success: false, message: 'Giờ mở/đóng cửa phải đúng định dạng HH:MM' });
    }
    if (!Number.isInteger(maxClassrooms) || maxClassrooms < 1 || maxClassrooms > 200) {
      return res.status(422).json({ success: false, message: 'Số lớp tối đa của phân hiệu phải từ 1 đến 200' });
    }

    let code = normalizeCampusCode(body.code, name);
    if (!CAMPUS_CODE_REGEX.test(code)) {
      return res.status(422).json({ success: false, message: 'Mã phân hiệu chỉ gồm chữ in hoa, số, gạch nối/dưới (2–20 ký tự)' });
    }

    const result = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : {};
      const tenant = await Tenant.findById(id).session(session || null);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      tenant.campuses = ensureMainCampusPresent(tenant.campuses, { openTime: defaultOpen, closeTime: defaultClose });
      let maxAllowed = tenant.quotas?.maxCampuses || 1;
      const activeOrUnlockedCount = tenant.campuses.filter((c) => c.isActive !== false && !c.platformLocked).length;
      let autoExpandedTo = null;

      if (activeOrUnlockedCount >= maxAllowed) {
        if (body.autoExpandQuota === true && activeOrUnlockedCount < 100) {
          autoExpandedTo = activeOrUnlockedCount + 1;
          const currentQuotas = tenant.quotas?.toObject?.() || tenant.quotas || {};
          tenant.quotas = {
            ...currentQuotas,
            maxCampuses: autoExpandedTo
          };
          maxAllowed = autoExpandedTo;
        } else {
          throw Object.assign(
            new Error(`Trường đã đạt giới hạn ${maxAllowed}/${maxAllowed} phân hiệu hoạt động. Vui lòng nâng hạn mức phân hiệu của trường trước khi tạo thêm.`),
            { statusCode: 403, code: 'QUOTA_EXCEEDED' }
          );
        }
      }

      if (tenant.campuses.some((c) => String(c.name || '').trim().toLowerCase() === name.toLowerCase())) {
        throw Object.assign(new Error(`Phân hiệu "${name}" đã tồn tại trong trường`), { statusCode: 409 });
      }

      if (!body.code) {
        let suffix = 2;
        while (tenant.campuses.some((c) => String(c.code || '').toUpperCase() === code)) {
          code = `${normalizeCampusCode('', name).slice(0, 16)}-${suffix}`;
          suffix += 1;
        }
      } else if (tenant.campuses.some((c) => String(c.code || '').toUpperCase() === code)) {
        throw Object.assign(new Error(`Mã phân hiệu "${code}" đã tồn tại trong trường`), { statusCode: 409 });
      }

      const newCampus = {
        code,
        name,
        address,
        phone,
        managerName,
        openTime,
        closeTime,
        maxClassrooms,
        maxStudents,
        maxStaff,
        notes,
        isActive: true
      };

      assertPerCampusQuotasWithinSchool([...tenant.campuses, newCampus], tenant.quotas);
      tenant.campuses.push(newCampus);
      await tenant.save(sessionOpt);

      const savedCampus = tenant.campuses[tenant.campuses.length - 1];
      await PlatformAuditLog.create(
        [{
          actorId: req.platformAdmin._id,
          actorUsername: req.platformAdmin.username,
          action: 'CREATE_SCHOOL_CAMPUS',
          targetType: 'tenant',
          targetId: String(tenant._id),
          details: {
            code: tenant.code,
            name: tenant.name,
            campusCode: savedCampus.code,
            campusName: savedCampus.name,
            maxClassrooms: savedCampus.maxClassrooms,
            maxStudents: savedCampus.maxStudents,
            maxStaff: savedCampus.maxStaff,
            ...(autoExpandedTo ? { autoExpandedMaxCampuses: autoExpandedTo } : {})
          }
        }],
        sessionOpt
      );

      return { tenant, createdCampus: savedCampus };
    });

    invalidatePlatformDashboardCache();
    const data = await listCampusesWithUsage(result.tenant.toObject());
    return res.status(201).json({
      success: true,
      message: `Đã khởi tạo phân hiệu "${result.createdCampus.name}" (${result.createdCampus.code}) cho trường ${result.tenant.name}.`,
      data,
      campus: result.createdCampus
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.statusCode ? error.message : 'Không thể khởi tạo phân hiệu mới'
    });
  }
};

/**
 * PUT /api/multi-school/schools/:id/campuses/:campusId
 * SuperAdmin cập nhật thông tin & hạn mức riêng (`maxClassrooms`, `maxStudents`, `maxStaff`) cho phân hiệu.
 */
const updateSchoolCampusBySuperAdmin = async (req, res) => {
  const { id, campusId } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  try {
    const maxStudents = parseOptionalPositiveInt(body.maxStudents, 'Hạn mức học sinh', 20000);
    const maxStaff = parseOptionalPositiveInt(body.maxStaff, 'Hạn mức nhân sự', 5000);

    const result = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : {};
      const tenant = await Tenant.findById(id).session(session || null);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      tenant.campuses = ensureMainCampusPresent(tenant.campuses);
      const idx = tenant.campuses.findIndex(
        (c) =>
          (c._id && String(c._id) === String(campusId)) ||
          String(c.code || '').toUpperCase() === String(campusId || '').toUpperCase()
      );
      if (idx === -1) throw Object.assign(new Error('Không tìm thấy phân hiệu cần cập nhật'), { statusCode: 404 });

      const target = tenant.campuses[idx];
      const previousName = target.name;
      const targetCode = String(target.code || '').toUpperCase();
      const isMainCampus = targetCode === 'CS-CHINH';

      if (body.name !== undefined) {
        const nextName = String(body.name || '').trim();
        if (!nextName || nextName.length > 120) {
          throw Object.assign(new Error('Tên phân hiệu không hợp lệ'), { statusCode: 422 });
        }
        const dup = tenant.campuses.some(
          (c, i) => i !== idx && String(c.name || '').trim().toLowerCase() === nextName.toLowerCase()
        );
        if (dup) throw Object.assign(new Error(`Tên phân hiệu "${nextName}" đã tồn tại`), { statusCode: 409 });
        target.name = nextName;
      }

      if (body.address !== undefined) target.address = String(body.address || '').trim().slice(0, 300);
      if (body.phone !== undefined) target.phone = String(body.phone || '').trim().slice(0, 20);
      if (body.managerName !== undefined) target.managerName = String(body.managerName || '').trim().slice(0, 120);
      if (body.openTime !== undefined) {
        const ot = String(body.openTime || '').trim();
        if (!TIME_HHMM_REGEX.test(ot)) throw Object.assign(new Error('Giờ mở cửa không hợp lệ'), { statusCode: 422 });
        target.openTime = ot;
      }
      if (body.closeTime !== undefined) {
        const ct = String(body.closeTime || '').trim();
        if (!TIME_HHMM_REGEX.test(ct)) throw Object.assign(new Error('Giờ đóng cửa không hợp lệ'), { statusCode: 422 });
        target.closeTime = ct;
      }
      if (body.maxClassrooms !== undefined && body.maxClassrooms !== '') {
        const mc = Number(body.maxClassrooms);
        if (!Number.isInteger(mc) || mc < 1 || mc > 200) {
          throw Object.assign(new Error('Số lớp tối đa phải từ 1 đến 200'), { statusCode: 422 });
        }
        target.maxClassrooms = mc;
      }
      if (maxStudents !== undefined) target.maxStudents = maxStudents;
      if (maxStaff !== undefined) target.maxStaff = maxStaff;
      if (body.notes !== undefined) target.notes = String(body.notes || '').trim().slice(0, 500);

      assertPerCampusQuotasWithinSchool(tenant.campuses, tenant.quotas);
      await tenant.save(sessionOpt);

      if (previousName && previousName !== target.name) {
        const exactOldRegex = { $regex: `^${escapeRegex(previousName)}$`, $options: 'i' };
        const matchOr = isMainCampus
          ? [{ campusCode: targetCode }, { campus: exactOldRegex }, { campus: { $in: ['', null] } }]
          : [{ campusCode: targetCode }, { campus: exactOldRegex }];
        await Promise.all([
          Classroom.updateMany({ tenantId: tenant._id, $or: matchOr }, { $set: { campus: target.name, campusCode: targetCode } }, sessionOpt),
          Employee.updateMany({ tenantId: tenant._id, $or: matchOr }, { $set: { campus: target.name, campusCode: targetCode } }, sessionOpt),
          TimekeepingDevice.updateMany({ tenantId: tenant._id, campus: exactOldRegex }, { $set: { campus: target.name } }, sessionOpt),
          User.updateMany(
            { tenantId: tenant._id, role: { $ne: 'parent' }, $or: [{ 'employeeInfo.campusCode': targetCode }, { 'employeeInfo.campus': exactOldRegex }] },
            { $set: { 'employeeInfo.campus': target.name, 'employeeInfo.campusCode': targetCode } },
            sessionOpt
          )
        ]);
      }

      await PlatformAuditLog.create(
        [{
          actorId: req.platformAdmin._id,
          actorUsername: req.platformAdmin.username,
          action: 'UPDATE_SCHOOL_CAMPUS',
          targetType: 'tenant',
          targetId: String(tenant._id),
          details: {
            code: tenant.code,
            campusCode: target.code,
            campusName: target.name,
            maxClassrooms: target.maxClassrooms,
            maxStudents: target.maxStudents,
            maxStaff: target.maxStaff
          }
        }],
        sessionOpt
      );

      return { tenant, campus: target };
    });

    invalidatePlatformDashboardCache();
    const data = await listCampusesWithUsage(result.tenant.toObject());
    return res.json({
      success: true,
      message: `Đã cập nhật phân hiệu "${result.campus.name}".`,
      data,
      campus: result.campus
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.statusCode ? error.message : 'Không thể cập nhật phân hiệu'
    });
  }
};

/**
 * DELETE /api/multi-school/schools/:id/campuses/:campusId
 * SuperAdmin xóa phân hiệu trống chưa từng phát sinh dữ liệu.
 */
const deleteSchoolCampusBySuperAdmin = async (req, res) => {
  const { id, campusId } = req.params;
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'ID trường học không hợp lệ' });
  }

  try {
    const result = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : {};
      const tenant = await Tenant.findById(id).session(session || null);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      const target = (tenant.campuses || []).find(
        (c) =>
          (c._id && String(c._id) === String(campusId)) ||
          String(c.code || '').toUpperCase() === String(campusId || '').toUpperCase()
      );
      if (!target) throw Object.assign(new Error('Không tìm thấy phân hiệu cần xóa'), { statusCode: 404 });

      const targetCode = String(target.code || '').toUpperCase();
      if (targetCode === 'CS-CHINH' || String(target.name || '').trim().toLowerCase() === 'cơ sở chính') {
        throw Object.assign(new Error('Không thể xóa Cơ sở chính mặc định của trường'), { statusCode: 409 });
      }

      const campusRegex = { $regex: `^${escapeRegex(target.name)}$`, $options: 'i' };
      const campusOrMatch = [{ campusCode: targetCode }, { campus: campusRegex }];

      const [classCount, empCount, deviceCount] = await Promise.all([
        Classroom.countDocuments({ tenantId: tenant._id, $or: campusOrMatch }).session(session || null),
        Employee.countDocuments({ tenantId: tenant._id, $or: campusOrMatch }).session(session || null),
        TimekeepingDevice.countDocuments({ tenantId: tenant._id, $or: campusOrMatch }).session(session || null)
      ]);

      if (classCount > 0 || empCount > 0 || deviceCount > 0) {
        throw Object.assign(
          new Error(
            `Phân hiệu "${target.name}" đang có dữ liệu liên kết (${classCount} lớp, ${empCount} nhân sự, ${deviceCount} thiết bị). Vui lòng dùng chức năng Khóa phân hiệu thay vì xóa.`
          ),
          { statusCode: 409 }
        );
      }

      tenant.campuses = (tenant.campuses || []).filter(
        (c) => String(c._id) !== String(target._id) && String(c.code || '').toUpperCase() !== targetCode
      );
      await tenant.save(sessionOpt);

      await PlatformAuditLog.create(
        [{
          actorId: req.platformAdmin._id,
          actorUsername: req.platformAdmin.username,
          action: 'DELETE_SCHOOL_CAMPUS',
          targetType: 'tenant',
          targetId: String(tenant._id),
          details: { code: tenant.code, campusCode: targetCode, campusName: target.name }
        }],
        sessionOpt
      );

      return { tenant, deletedName: target.name };
    });

    invalidatePlatformDashboardCache();
    const data = await listCampusesWithUsage(result.tenant.toObject());
    return res.json({
      success: true,
      message: `Đã xóa phân hiệu "${result.deletedName}".`,
      data
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.statusCode ? error.message : 'Không thể xóa phân hiệu'
    });
  }
};

/**
 * PATCH /api/multi-school/schools/:id/campuses/:campusId/lock
 */
const setSchoolCampusLockBySuperAdmin = async (req, res) => {
  const { id, campusId } = req.params;
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (!isValidId(id) || !isValidId(campusId)) {
    return res.status(400).json({ success: false, message: 'ID trường hoặc phân hiệu không hợp lệ' });
  }
  if (typeof body.locked !== 'boolean') {
    return res.status(422).json({ success: false, message: 'Thiếu thao tác khóa / mở khóa phân hiệu' });
  }

  try {
    const result = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : {};
      const tenant = await Tenant.findById(id).session(session || null);
      if (!tenant) throw Object.assign(new Error('Không tìm thấy trường học'), { statusCode: 404 });

      const { campus, before } = applyCampusPlatformLock({
        tenant,
        campusId,
        locked: body.locked,
        reason: body.reason,
        actorUsername: req.platformAdmin?.username
      });
      await tenant.save(sessionOpt);

      await PlatformAuditLog.create(
        [{
          actorId: req.platformAdmin._id,
          actorUsername: req.platformAdmin.username,
          action: body.locked ? 'LOCK_SCHOOL_CAMPUS' : 'UNLOCK_SCHOOL_CAMPUS',
          targetType: 'tenant',
          targetId: String(tenant._id),
          details: {
            code: tenant.code,
            name: tenant.name,
            campusId: String(campus._id),
            campusName: campus.name,
            reason: body.locked ? campus.platformLockReason : (typeof body.reason === 'string' ? body.reason.trim() : ''),
            changes: [{
              field: `campuses.${campus.code || campus.name}`,
              label: `Phân hiệu ${campus.name}`,
              before: before.platformLocked ? 'Bị khóa' : (before.isActive ? 'Đang hoạt động' : 'Trường tự ngưng'),
              after: body.locked ? 'Bị khóa' : 'Đang hoạt động'
            }]
          }
        }],
        sessionOpt
      );
      return { tenant, campus };
    });

    invalidatePlatformDashboardCache();
    const data = await listCampusesWithUsage(result.tenant.toObject());
    return res.json({
      success: true,
      message: body.locked
        ? `Đã khóa phân hiệu "${result.campus.name}". Nhân sự thuộc phân hiệu này sẽ bị đăng xuất ngay.`
        : `Đã mở khóa phân hiệu "${result.campus.name}".`,
      data
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.statusCode ? error.message : 'Không thể cập nhật trạng thái phân hiệu'
    });
  }
};

module.exports = {
  listSchoolCampusesBySuperAdmin,
  createSchoolCampusBySuperAdmin,
  updateSchoolCampusBySuperAdmin,
  deleteSchoolCampusBySuperAdmin,
  setSchoolCampusLockBySuperAdmin
};
