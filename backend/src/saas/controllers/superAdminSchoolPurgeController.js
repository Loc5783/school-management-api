'use strict';

/**
 * @fileoverview Controller xử lý Dọn dữ liệu phát sinh, Xóa trắng trường học & Xóa vĩnh viễn trường (`superAdminSchoolPurgeController`).
 *
 * Chỉ dành riêng cho vai trò `platform_lead` (SuperAdmin):
 * 1. Kiểm tra & chuẩn hóa tham số đầu vào;
 * 2. Gọi `superAdminSchoolPurgeService` kèm ngữ cảnh `{ actor, ipAddress, userAgent }`;
 * 3. Trả kết quả HTTP chuẩn xác.
 */

const { extractClientIp, extractUserAgent } = require('../../utils/platformAuditContext');
const {
  PURGE_MODES,
  previewSchoolPurgeImpact,
  executeSchoolPurgeOrDelete
} = require('../../services/superAdminSchoolPurgeService');

/**
 * Xem trước số lượng bản ghi bị ảnh hưởng trước khi SuperAdmin xác nhận dọn/xóa 1 hoặc nhiều trường.
 */
const previewSchoolPurgeHandler = async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body?.schoolIds)
      ? req.body.schoolIds
      : req.params?.id
        ? [req.params.id]
        : [];
    const data = await previewSchoolPurgeImpact(rawIds);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể tải thông tin kiểm tra dữ liệu trường học.'
    });
  }
};

/**
 * Thực thi Dọn dữ liệu phát sinh (`CLEAN_TRANSACTIONS`), Xóa trắng dữ liệu trường (`WIPE_BLANK`)
 * hoặc Xóa vĩnh viễn trường học (`DELETE_SCHOOL`).
 */
const executeSchoolPurgeHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const schoolIds = Array.isArray(body.schoolIds) && body.schoolIds.length > 0
      ? body.schoolIds
      : req.params?.id
        ? [req.params.id]
        : [];
    const mode = req.method === 'DELETE' && !body.mode
      ? PURGE_MODES.DELETE_SCHOOL
      : body.mode;

    const result = await executeSchoolPurgeOrDelete({
      schoolIds,
      mode,
      confirmText: body.confirmText,
      reason: body.reason,
      superAdminPassword: body.superAdminPassword,
      actor: req.platformAdmin,
      ipAddress: req.clientIp || extractClientIp(req),
      userAgent: req.clientUserAgent || extractUserAgent(req)
    });

    const modeLabel =
      result.mode === PURGE_MODES.DELETE_SCHOOL
        ? 'Đã xóa vĩnh viễn trường học'
        : result.mode === PURGE_MODES.WIPE_BLANK
          ? `Đã xóa trắng dữ liệu ${result.schoolCount} trường học`
          : `Đã dọn dữ liệu phát sinh của ${result.schoolCount} trường học`;

    return res.status(200).json({
      success: true,
      message: `${modeLabel} (${result.totalDeletedRecords.toLocaleString('vi-VN')} bản ghi) và ghi Nhật ký Kiểm toán kèm địa chỉ IP.`,
      data: result
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Không thể thực hiện dọn dữ liệu hoặc xóa trường học.'
    });
  }
};

module.exports = {
  previewSchoolPurgeHandler,
  executeSchoolPurgeHandler
};
