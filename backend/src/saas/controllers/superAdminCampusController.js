'use strict';

/**
 * @fileoverview SuperAdmin quản lý Phân hiệu của từng trường: xem quy mô từng phân hiệu, Khóa / Mở khóa phân hiệu.
 *
 * NOTE: Hạn mức `quotas.maxCampuses` vẫn được lưu qua `PUT /schools/:id` (updateSchoolAndAdmin).
 * Khi giảm hạn mức thấp hơn số phân hiệu đang hoạt động, SuperAdmin khóa bớt phân hiệu tại đây trước rồi mới lưu.
 */

const mongoose = require('mongoose');
const Tenant = require('../../models/zone1_system/Tenant');
const PlatformAuditLog = require('../../models/zone1_system/PlatformAuditLog');
const { invalidatePlatformDashboardCache } = require('../../services/superAdminControlService');
const { listCampusesWithUsage, applyCampusPlatformLock } = require('../../services/campusLockService');
const { runSafeTransaction } = require('../../utils/safeTransaction');

const isValidId = (value) => mongoose.Types.ObjectId.isValid(String(value || ''));

/**
 * GET /api/multi-school/schools/:id/campuses
 * Trả danh sách phân hiệu + số nhân sự / lớp đang gắn với từng phân hiệu + hạn mức.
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
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Không thể tải danh sách phân hiệu của trường' });
  }
};

/**
 * PATCH /api/multi-school/schools/:id/campuses/:campusId/lock
 * Body: `{ locked: boolean, reason?: string }` — lý do bắt buộc khi khóa.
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
  setSchoolCampusLockBySuperAdmin
};

