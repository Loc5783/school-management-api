'use strict';

/**
 * @fileoverview Controller chuẩn của Module Dinh dưỡng & Xếp lịch Thực đơn Ngẫu nhiên của Trường (`nutrition.controller.js`).
 *
 * Tuân thủ kỷ luật `AGENTS.md`: Controller <= 150 dòng, chỉ nhận & validate dữ liệu, gọi Service, trả HTTP response chuẩn.
 */

const { resolveTenantContext } = require('../../services/tenantFilterService');
const { logUnexpectedControllerError } = require('../../utils/controllerErrorLogger');
const {
  validateRandomMenuInput,
  validateQuickSchoolDishInput
} = require('./nutrition.validator');
const { generateSchoolRandomWeeklyMenu } = require('./services/schoolRandomMenu.service');
const { createQuickSchoolDish } = require('./services/schoolDishQuickCreate.service');

/**
 * Xếp ngẫu nhiên Thực đơn Tuần 5 ngày kết hợp Món riêng của trường & Kho chuẩn Bộ Y tế
 * (`POST /api/nutrition/menus/auto-generate`).
 */
const handleAutoGenerateSchoolMenu = async (req, res) => {
  try {
    const validated = validateRandomMenuInput(req.body || {});
    const result = await generateSchoolRandomWeeklyMenu(req, validated);
    return res.status(200).json({
      success: true,
      message: result.message,
      data: result.data
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || undefined,
        message: err.message
      });
    }
    logUnexpectedControllerError('Lỗi handleAutoGenerateSchoolMenu:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể tự động xếp thực đơn tuần thông minh'
    });
  }
};

/**
 * Tạo nhanh món ăn riêng của nhà trường ngay trong Studio Lập Thực đơn Tuần & Ngăn Xếp ngẫu nhiên
 * (`POST /api/nutrition/dishes/quick-school`).
 */
const handleCreateQuickSchoolDish = async (req, res) => {
  try {
    const ctx = resolveTenantContext(req);
    if (!ctx.isValid || !ctx.tenantId) {
      return res.status(403).json({
        success: false,
        message: 'Ngữ cảnh trường học không hợp lệ'
      });
    }
    const validated = validateQuickSchoolDishInput(req.body || {});
    const dish = await createQuickSchoolDish({ tenantId: ctx.tenantId }, validated);
    return res.status(201).json({
      success: true,
      message: `Đã thêm món "${dish.name}" vào danh mục món riêng của trường.`,
      data: dish
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Tên món ăn này đã tồn tại trong danh mục riêng của trường.'
      });
    }
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message
      });
    }
    logUnexpectedControllerError('Lỗi handleCreateQuickSchoolDish:', err);
    return res.status(500).json({
      success: false,
      message: 'Không thể lưu món ăn riêng của trường'
    });
  }
};

module.exports = {
  handleAutoGenerateSchoolMenu,
  handleCreateQuickSchoolDish
};
