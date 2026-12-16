'use strict';
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');

/**
 * @fileoverview Controller xử lý Webhook nhận sự kiện chấm công từ máy Hikvision (`/api/attendance/webhook`).
 *
 * // NOTE: Tuân thủ quy tắc phần cứng từ `JussStudio/BE` — `handleWebhook` LUÔN trả về HTTP 200 kể cả khi
 * xảy ra lỗi nội bộ trong khối `catch`, nhằm tránh việc máy Hikvision đẩy lại sự kiện liên tục gây tràn bộ nhớ thiết bị.
 */

const mongoose = require('mongoose');
const Tenant = require('../models/zone1_system/Tenant');
const {
  captureIncomingWebhook,
  listWebhookLogs,
  getWebhookLogDetail
} = require('../services/timekeepingWebhookService');

/**
 * Kiểm tra nhanh trạng thái hoạt động của endpoint Webhook trên trình duyệt hoặc máy chấm công
 * (`GET /api/attendance/webhook` & `GET /api/attendance/webhook/:schoolCode`).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
const pingWebhook = async (req, res) => {
  const rawCode = req.params?.schoolCode ? String(req.params.schoolCode).trim().toUpperCase() : null;
  let schoolActive = null;
  let schoolName = null;

  if (rawCode && mongoose.connection.readyState === 1) {
    try {
      const tenant = await Tenant.findOne({ code: rawCode }).select('name status').lean();
      schoolActive = Boolean(tenant && tenant.status === 'active');
      schoolName = tenant?.name || null;
    } catch {
      schoolActive = null;
    }
  }

  return res.status(200).json({
    success: true,
    status: 'OK',
    authRequired: true,
    message: rawCode
      ? (schoolActive
          ? `Webhook đồng bộ chấm công & điểm danh của trường ${rawCode} (${schoolName}) đang sẵn sàng hoạt động`
          : `Endpoint /api/attendance/webhook/${rawCode} đã kết nối (lưu ý kiểm tra mã trường ${rawCode} đang hoạt động)`)
      : 'Endpoint /api/attendance/webhook đang hoạt động sẵn sàng nhận dữ liệu Hikvision',
    serverTime: new Date().toISOString(),
    schoolCode: rawCode,
    schoolActive,
    schoolName,
    endpointPath: rawCode ? `/api/attendance/webhook/${rawCode}` : '/api/attendance/webhook'
  });
};

/**
 * Nhận sự kiện đẩy về từ máy chấm công Hikvision (`POST /api/attendance/webhook` & `/api/attendance/webhook/:schoolCode`).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
const handleWebhook = async (req, res) => {
  try {
    const result = await captureIncomingWebhook(req);
    if (result.deviceAuthRejected) {
      return res.status(result.httpStatus || 403).json({
        success: false,
        code: result.rejectCode || 'UNREGISTERED_DEVICE',
        message: result.rejectMessage || 'Thiết bị máy quét chưa được đăng ký hoặc không hợp lệ.'
      });
    }
    return res.status(200).json({
      success: true,
      message: 'Success',
      skippedNoise: result.skippedNoise,
      crossCampusSerialBlocked: Boolean(result.crossCampusSerialBlocked),
      logId: result.savedId,
      persisted: result.persisted,
      payloadFormat: result.record.payloadFormat,
      hikvisionSummary: result.record.hikvisionSummary,
      attendanceResult: result.attendanceResult || null,
      filesCount: result.record.filesMeta?.length || 0
    });
  } catch (error) {
    logUnexpectedControllerError('[Controller Error - Webhook Chấm Công]:', error.message);
    // Vẫn trả HTTP 200 giống JussStudio/BE để tránh máy Hikvision retry dồn ứ hàng đợi trên phần cứng
    return res.status(200).json({
      success: false,
      message: 'Success',
      error: 'Đã tiếp nhận tín hiệu nhưng gặp lỗi khi ghi nhật ký nội bộ'
    });
  }
};

/**
 * Xem danh sách các gói tin Webhook chấm công đã lưu trong MongoDB (`GET /api/attendance/webhook/logs`).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
const getWebhookLogs = async (req, res) => {
  try {
    const resolvedTenantId = req.user?.tenantId || req.tenantId || req.schoolTenant?._id || null;
    if (!resolvedTenantId && process.env.USE_LEGACY_APP !== 'true') {
      return res.status(403).json({
        success: false,
        code: 'TENANT_CONTEXT_REQUIRED',
        message: 'Yêu cầu ngữ cảnh trường học hợp lệ để xem nhật ký Webhook'
      });
    }
    const result = await listWebhookLogs({
      tenantId: resolvedTenantId,
      schoolCode: req.query.schoolCode || null,
      page: req.query.page,
      limit: req.query.limit
    });

    return res.status(200).json({
      success: true,
      message: 'Lấy danh sách gói tin Webhook chấm công thành công',
      data: result.items,
      pagination: result.pagination
    });
  } catch (error) {
    logUnexpectedControllerError('[TimekeepingWebhookController] Lỗi truy vấn danh sách Webhook logs:', error.message);
    return res.status(500).json({
      success: false,
      code: 'WEBHOOK_LOGS_QUERY_FAILED',
      message: 'Không thể tải danh sách gói tin Webhook lúc này'
    });
  }
};

/**
 * Xem chi tiết toàn bộ 1 gói tin Webhook theo ID (`GET /api/attendance/webhook/logs/:id`).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
const getWebhookLogById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_WEBHOOK_LOG_ID',
        message: 'Mã bản ghi gói tin Webhook không hợp lệ'
      });
    }
    const resolvedTenantId = req.user?.tenantId || req.tenantId || req.schoolTenant?._id || null;
    if (!resolvedTenantId && process.env.USE_LEGACY_APP !== 'true') {
      return res.status(403).json({
        success: false,
        code: 'TENANT_CONTEXT_REQUIRED',
        message: 'Yêu cầu ngữ cảnh trường học hợp lệ'
      });
    }
    const detail = await getWebhookLogDetail(
      req.params.id,
      resolvedTenantId
    );

    if (!detail) {
      return res.status(404).json({
        success: false,
        code: 'WEBHOOK_LOG_NOT_FOUND',
        message: 'Không tìm thấy bản ghi gói tin Webhook yêu cầu'
      });
    }

    return res.status(200).json({
      success: true,
      data: detail
    });
  } catch (error) {
    logUnexpectedControllerError('[TimekeepingWebhookController] Lỗi truy vấn chi tiết Webhook log:', error.message);
    return res.status(500).json({
      success: false,
      code: 'WEBHOOK_LOG_DETAIL_FAILED',
      message: 'Không thể tải chi tiết gói tin Webhook lúc này'
    });
  }
};

module.exports = {
  pingWebhook,
  handleWebhook,
  receiveHikvisionWebhook: handleWebhook,
  getWebhookLogs,
  getWebhookLogById
};
