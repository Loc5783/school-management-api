'use strict';

/**
 * @fileoverview Lưu ngữ cảnh phiên Hỗ trợ Kỹ thuật của SuperAdmin (AsyncLocalStorage)
 * trong suốt vòng đời HTTP request để mọi bản ghi Nhật ký Kiểm toán (`AuditLog`)
 * tự động ghi nhận chính xác `SuperAdmin @<username> (Phiên hỗ trợ)` và lý do hỗ trợ,
 * kể cả khi tầng Controller/Service đọc lại hồ sơ `User` từ MongoDB.
 */

const { AsyncLocalStorage } = require('async_hooks');

const actorContextStorage = new AsyncLocalStorage();

/**
 * Chạy callback trong ngữ cảnh phiên hỗ trợ của SuperAdmin.
 *
 * @param {{ isVendorSupport: boolean, vendorUsername: string, supportReason?: string }} context
 * @param {Function} fn
 */
const runWithActorContext = (context, fn) => actorContextStorage.run(context, fn);

/**
 * Lấy ngữ cảnh người thực thi hiện tại của request (nếu có).
 *
 * @returns {{ isVendorSupport?: boolean, vendorUsername?: string, supportReason?: string } | null}
 */
const getCurrentActorContext = () => actorContextStorage.getStore() || null;

module.exports = {
  runWithActorContext,
  getCurrentActorContext
};

