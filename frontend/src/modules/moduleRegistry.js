/**
 * @fileoverview Bộ Đăng ký Phân hệ Giao diện Pluggable tại Frontend (`moduleRegistry`).
 *
 * Mục đích kiến trúc (theo Điều 1.1 & 1.2 `AGENTS.md`):
 * - Tập trung metadata định tuyến và cờ gói bản quyền (`requiredModule`) của từng phân hệ trong
 *   `frontend/src/modules/<module-name>/index.js`.
 * - Giúp kiểm tra bật/tắt tính năng theo `tenant.enabledModules` nhất quán giữa Router và Sidebar.
 */

const frontendModules = new Map();

/**
 * Đăng ký một Module Frontend chuẩn vào danh mục ứng dụng.
 *
 * @param {Object} definition - Cấu hình Public Facade của module giao diện
 * @param {string} definition.moduleKey - Mã định danh duy nhất của module (VD: `'cashbook'`)
 * @param {string | null} [definition.requiredTenantModule=null] - Cờ gói cước trên `tenant.enabledModules` (VD: `'finance'`)
 * @param {string} definition.title - Tên hiển thị tiếng Việt của phân hệ
 * @param {Array<{ path: string, allowedRoles?: string[] }>} [definition.routes=[]] - Danh sách route thuộc module
 * @returns {Object} Cấu hình module đã đóng băng
 */
export function registerFrontendModule(definition) {
  if (!definition || typeof definition.moduleKey !== 'string' || !definition.moduleKey.trim()) {
    throw new Error('[FrontendModuleRegistry] Thiếu moduleKey hợp lệ khi đăng ký module.');
  }

  const key = definition.moduleKey.trim();
  const normalized = Object.freeze({
    moduleKey: key,
    requiredTenantModule: definition.requiredTenantModule || null,
    title: definition.title || key,
    routes: Object.freeze([...(definition.routes || [])])
  });

  frontendModules.set(key, normalized);
  return normalized;
}

/**
 * Trả về danh sách toàn bộ Module Frontend đã đăng ký.
 *
 * @returns {Array<Object>}
 */
export function getRegisteredFrontendModules() {
  return [...frontendModules.values()];
}
