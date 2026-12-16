'use strict';

/**
 * @fileoverview Bộ Đăng ký Phân hệ Nghiệp vụ Pluggable tại Backend (`moduleRegistry`).
 *
 * Mục đích kiến trúc (theo Điều 1.1 & 1.2 `AGENTS.md`):
 * - Cho phép mỗi phân hệ nghiệp vụ trong `backend/src/modules/<module-name>/index.js` tự khai báo
 *   `moduleKey`, các đường dẫn định tuyến (`mountPaths`), điều kiện mở theo `saasMode` và danh sách
 *   `publicServices` (cổng giao tiếp liên module duy nhất).
 * - Giúp `assembleSaasApp.js` gắn tự động các module đã chuyển đổi mà không phải sửa tay danh sách import dài.
 */

const registeredModules = new Map();

/**
 * Đăng ký một Module Backend chuẩn vào hệ thống.
 *
 * @param {Object} definition - Cấu hình Public Facade của module
 * @param {string} definition.moduleKey - Mã định danh duy nhất của module (VD: `'cashbook'`, `'nutrition'`)
 * @param {string} [definition.licenseModuleKey] - Mã gói cước kiểm tra trên `tenant.enabledModules` (VD: `'finance'`)
 * @param {string[]} [definition.mountPaths=[]] - Danh sách prefix đường dẫn gắn router (VD: `['/api/v1/finance', '/api/finance']`)
 * @param {(saasMode: string) => boolean} [definition.isAllowedInMode] - Hàm kiểm tra `saasMode` được phép mở route
 * @param {import('express').Router} [definition.router] - Express Router của module
 * @param {Record<string, Function>} [definition.publicServices={}] - Các hàm dịch vụ cho phép module khác gọi
 * @returns {Object} Bản ghi module đã chuẩn hóa
 */
const registerBackendModule = (definition) => {
  if (!definition || typeof definition.moduleKey !== 'string' || !definition.moduleKey.trim()) {
    throw new Error('[ModuleRegistry] Mỗi module bắt buộc khai báo moduleKey hợp lệ.');
  }

  const key = definition.moduleKey.trim();
  const normalized = Object.freeze({
    moduleKey: key,
    licenseModuleKey: definition.licenseModuleKey || key,
    mountPaths: Array.isArray(definition.mountPaths) ? [...definition.mountPaths] : [],
    isAllowedInMode:
      typeof definition.isAllowedInMode === 'function' ? definition.isAllowedInMode : () => true,
    router: definition.router || null,
    publicServices: Object.freeze({ ...(definition.publicServices || {}) })
  });

  registeredModules.set(key, normalized);
  return normalized;
};

/**
 * Lấy danh sách toàn bộ Module Backend đã đăng ký.
 *
 * @returns {Array<Object>}
 */
const getRegisteredBackendModules = () => [...registeredModules.values()];

/**
 * Truy xuất tập dịch vụ Public Facade của một module theo `moduleKey`.
 * NOTE: Các phân hệ khác chỉ được giao tiếp chéo thông qua hàm này hoặc `modules/<name>/index.js`.
 *
 * @param {string} moduleKey - Mã định danh module đích
 * @returns {Record<string, Function>}
 */
const getModulePublicServices = (moduleKey) => {
  const found = registeredModules.get(String(moduleKey || '').trim());
  if (!found) {
    throw new Error(`[ModuleRegistry] Không tìm thấy module "${moduleKey}" trong danh mục đã đăng ký.`);
  }
  return found.publicServices;
};

/**
 * Gắn toàn bộ router của các module đã đăng ký vào ứng dụng Express theo `saasMode`.
 *
 * @param {import('express').Application} app - Ứng dụng Express đích
 * @param {string} saasMode - Chế độ SaaS hiện hành (VD: `'phase1e'`)
 */
const mountRegisteredBackendModules = (app, saasMode) => {
  for (const mod of registeredModules.values()) {
    if (!mod.router || mod.mountPaths.length === 0) {
      continue;
    }
    if (!mod.isAllowedInMode(saasMode)) {
      continue;
    }
    for (const prefix of mod.mountPaths) {
      app.use(prefix, mod.router);
    }
  }
};

module.exports = {
  registerBackendModule,
  getRegisteredBackendModules,
  getModulePublicServices,
  mountRegisteredBackendModules
};
