'use strict';

/**
 * @fileoverview Dịch vụ quản lý vòng đời trạng thái Áp dụng / Ngừng áp dụng / Xóa Bộ Thực đơn Tuần Mẫu
 * cấp Hệ thống (`MenuTemplate`) dành cho SuperAdmin (khắc phục NUT-07).
 *
 * Quy tắc nghiệp vụ:
 * - "Ngừng áp dụng" (`status = 'inactive'`): Giữ nguyên thực đơn mẫu trong trang quản trị SuperAdmin
 *   (kèm nhãn "Đã ngừng áp dụng" và nút "Áp dụng lại"), đồng thời ẩn ngay lập tức khỏi danh sách gợi ý
 *   `GET /api/nutrition/menu-templates` của tất cả các trường học; các tuần thực đơn cũ trường đã tạo vẫn an toàn.
 * - "Áp dụng lại" (`status = 'active'`): Mở lại gợi ý thực đơn mẫu cho các trường.
 * - "Xóa" (`permanent = true`): Cho phép xóa hẳn các thực đơn mẫu tùy chỉnh / thực đơn test do SuperAdmin tự tạo;
 *   bảo vệ 12 bộ thực đơn chuẩn mặc định gốc của nền tảng (hướng dẫn dùng "Ngừng áp dụng").
 */

const MenuTemplate = require('../models/zone5_nutrition/MenuTemplate');
const PlatformAuditLog = require('../models/zone1_system/PlatformAuditLog');
const { extractClientIp, extractUserAgent } = require('../utils/platformAuditContext');
const { isValidObjectId } = require('../utils/idValidation');
const {
  DEFAULT_MENU_TEMPLATES,
  evaluateMacroBalance
} = require('./platformNutritionLibraryService');

const BUILTIN_TEMPLATE_CODE_SET = new Set(
  (DEFAULT_MENU_TEMPLATES || []).map((tpl) => String(tpl.code || '').trim().toUpperCase()).filter(Boolean)
);

/**
 * Ghi vết kiểm toán nền tảng khi SuperAdmin ngừng áp dụng / kích hoạt lại / xóa Thực đơn Mẫu.
 *
 * @param {Object} req - Express Request chứa `platformAdmin`.
 * @param {string} action - Mã hành động kiểm toán.
 * @param {Object} templateDoc - Bản ghi `MenuTemplate`.
 * @param {Object} details - Chi tiết bổ sung.
 * @returns {Promise<void>}
 */
async function recordMenuTemplateAudit(req, action, templateDoc, details = {}) {
  const admin = req?.platformAdmin;
  if (!admin?._id) return;
  await PlatformAuditLog.create({
    actorId: admin._id,
    actorUsername: admin.username || 'superadmin',
    actorFullName: admin.fullName || admin.username || 'SuperAdmin',
    action,
    targetType: 'MenuTemplate',
    targetId: String(templateDoc._id),
    ipAddress: extractClientIp(req),
    userAgent: extractUserAgent(req),
    details: {
      code: templateDoc.code,
      name: templateDoc.name,
      targetAgeGroup: templateDoc.targetAgeGroup,
      ...details
    },
    occurredAt: new Date()
  }).catch(() => {});
}

/**
 * Chuyển trạng thái `active` <-> `inactive` ("Đang áp dụng" / "Ngừng áp dụng") cho một Thực đơn Tuần Mẫu.
 *
 * @param {Object} params
 * @param {string} params.templateId - ObjectId của `MenuTemplate`.
 * @param {string} [params.nextStatus] - `'active'` hoặc `'inactive'` (nếu bỏ trống sẽ tự đảo trạng thái hiện tại).
 * @param {Object} [params.req] - Express Request phục vụ ghi nhật ký kiểm toán.
 * @returns {Promise<{ statusCode: number, body: Object }>}
 */
async function togglePlatformMenuTemplateStatus({ templateId, nextStatus, req }) {
  if (!isValidObjectId(templateId)) {
    return { statusCode: 400, body: { success: false, message: 'ID Thực đơn Mẫu không hợp lệ' } };
  }

  const existing = await MenuTemplate.findById(templateId);
  if (!existing) {
    return { statusCode: 404, body: { success: false, message: 'Không tìm thấy Bộ Thực đơn Tuần Mẫu' } };
  }

  const resolvedStatus =
    nextStatus !== undefined && nextStatus !== null && String(nextStatus).trim() !== ''
      ? String(nextStatus).trim().toLowerCase()
      : existing.status === 'inactive'
        ? 'active'
        : 'inactive';

  if (!['active', 'inactive'].includes(resolvedStatus)) {
    return {
      statusCode: 422,
      body: { success: false, message: 'Trạng thái thực đơn mẫu chỉ nhận "active" hoặc "inactive"' }
    };
  }

  const previousStatus = existing.status || 'active';
  existing.status = resolvedStatus;
  await existing.save();

  await recordMenuTemplateAudit(
    req,
    resolvedStatus === 'inactive' ? 'DEACTIVATE_PLATFORM_MENU_TEMPLATE' : 'ACTIVATE_PLATFORM_MENU_TEMPLATE',
    existing,
    { previousStatus, status: resolvedStatus }
  );

  const message =
    resolvedStatus === 'inactive'
      ? `Đã ngừng áp dụng Bộ Thực đơn Mẫu "${existing.name}". Các trường sẽ không còn thấy mẫu này trong danh sách gợi ý.`
      : `Đã mở áp dụng lại Bộ Thực đơn Mẫu "${existing.name}" trong danh sách gợi ý cho các trường.`;

  return {
    statusCode: 200,
    body: {
      success: true,
      message,
      data: {
        ...existing.toObject(),
        macroEvaluation: evaluateMacroBalance(
          existing.averageNutrition || {},
          existing.targetAgeGroup || 'preschool',
          existing.mealScheduleMode || 'full_boarding_breakfast'
        )
      }
    }
  };
}

/**
 * Xóa vĩnh viễn Thực đơn Mẫu tùy chỉnh (`permanent = true`) hoặc ngừng áp dụng an toàn (tương thích ngược).
 *
 * @param {Object} params
 * @param {string} params.templateId - ObjectId của `MenuTemplate`.
 * @param {boolean} [params.permanent=false] - `true` nếu người dùng bấm nút "Xóa" riêng biệt.
 * @param {Object} [params.req] - Express Request.
 * @returns {Promise<{ statusCode: number, body: Object }>}
 */
async function removeOrDeactivatePlatformMenuTemplate({ templateId, permanent = false, req }) {
  if (!permanent) {
    return togglePlatformMenuTemplateStatus({ templateId, nextStatus: 'inactive', req });
  }

  if (!isValidObjectId(templateId)) {
    return { statusCode: 400, body: { success: false, message: 'ID Thực đơn Mẫu không hợp lệ' } };
  }

  const existing = await MenuTemplate.findById(templateId);
  if (!existing) {
    return { statusCode: 404, body: { success: false, message: 'Không tìm thấy Bộ Thực đơn Tuần Mẫu' } };
  }

  const upperCode = String(existing.code || '').trim().toUpperCase();
  if (BUILTIN_TEMPLATE_CODE_SET.has(upperCode)) {
    return {
      statusCode: 409,
      body: {
        success: false,
        code: 'BUILTIN_TEMPLATE_PROTECTED',
        message: `Bộ thực đơn chuẩn hệ thống "${existing.name}" (${existing.code}) được bảo vệ không xóa cứng. Vui lòng bấm "Ngừng áp dụng" để ẩn khỏi gợi ý các trường.`
      }
    };
  }

  await existing.deleteOne();
  await recordMenuTemplateAudit(req, 'DELETE_PLATFORM_MENU_TEMPLATE', existing, { permanent: true });

  return {
    statusCode: 200,
    body: {
      success: true,
      action: 'deleted',
      message: `Đã xóa vĩnh viễn Bộ Thực đơn Mẫu "${existing.name}" khỏi thư viện.`
    }
  };
}

module.exports = {
  BUILTIN_TEMPLATE_CODE_SET,
  togglePlatformMenuTemplateStatus,
  removeOrDeactivatePlatformMenuTemplate
};
