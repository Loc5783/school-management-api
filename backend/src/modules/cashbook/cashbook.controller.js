'use strict';

/**
 * @fileoverview Bộ điều khiển HTTP của Module Sổ quỹ (`cashbook.controller` — <= 150 dòng theo `AGENTS.md`).
 * Chỉ thực hiện 3 bước: (1) Kiểm tra ngữ cảnh & đầu vào, (2) Gọi tầng `cashbook.service`, (3) Trả kết quả HTTP chuẩn.
 */

const { assertTenantContext } = require('../../services/tenantFilterService');
const { getReqCampusContext } = require('../../services/campusScopeService');
const { logUnexpectedControllerError } = require('../../utils/controllerErrorLogger');
const { CASHBOOK_PAGE_SIZE, ALLOWED_RECONCILIATION_ROLES } = require('./cashbook.constants');
const { validateCashbookQuery, validateReconciliationPayload } = require('./cashbook.validator');
const { getCashbookData, recordDailyReconciliation } = require('./services/cashbook.service');

/**
 * Xử lý `GET /api/finance/cashbook`: Tra cứu sổ dòng tiền nội bộ và bảng đối chiếu theo ngày.
 */
const getCashbook = async (req, res) => {
  try {
    assertTenantContext(req);
    const { from, to, page } = validateCashbookQuery(req.query);
    const { rows, daily, overall } = await getCashbookData({ from, to, context: req });

    const startIdx = (page - 1) * CASHBOOK_PAGE_SIZE;
    return res.json({
      success: true,
      data: rows.slice(startIdx, startIdx + CASHBOOK_PAGE_SIZE),
      daily,
      overall,
      pagination: {
        page,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / CASHBOOK_PAGE_SIZE))
      }
    });
  } catch (error) {
    logUnexpectedControllerError('Tra cứu sổ quỹ đối soát', error);
    return res.status(error.statusCode || 500).json({
      message: error.message || 'Không thể tải sổ đối soát'
    });
  }
};

/**
 * Xử lý `PUT /api/finance/cashbook/reconciliation`: Ghi nhận hoặc cập nhật đối soát sổ quỹ cuối ngày.
 */
const saveDailyReconciliation = async (req, res) => {
  try {
    assertTenantContext(req);
    if (
      ALLOWED_RECONCILIATION_ROLES.includes(req.user?.role) &&
      getReqCampusContext(req).isBranchLocked
    ) {
      return res.status(403).json({
        code: 'CAMPUS_RECONCILIATION_FORBIDDEN',
        message: 'Chỉ Kế toán trưởng hoặc Ban Giám hiệu Cơ sở chính mới có quyền chốt đối soát sổ quỹ tổng toàn trường'
      });
    }

    const payload = validateReconciliationPayload(req.body);
    const result = await recordDailyReconciliation({ reqContext: req, payload });

    return res.json({
      success: true,
      data: result,
      message: 'Đã lưu số đối chiếu thủ công. Chưa xác minh tự động với ngân hàng.'
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        message: 'Ngày này đã có bản đối soát hoặc xung đột hệ thống. Hãy tải lại.'
      });
    }
    logUnexpectedControllerError('Lưu đối soát sổ quỹ', error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : 'Không thể lưu đối soát'
    });
  }
};

module.exports = {
  getCashbook,
  saveDailyReconciliation
};
