/**
 * @fileoverview [P1-4] Quy tắc kiểm tra quyền tự phê duyệt thực đơn phía giao diện (đồng bộ 100% với API).
 * Nhận tham số nguyên thủy (`string`, `boolean`) để tương thích tối đa với React Compiler.
 */

export const MIN_SELF_APPROVAL_REASON_LENGTH = 20;

/**
 * Kiểm tra thực đơn đang xét có phải do chính `currentUserId` tạo hay không.
 * @param {object|null} menu
 * @param {string} currentUserId
 * @returns {boolean}
 */
export function isMenuCreatedByUserId(menu, currentUserId) {
  if (!menu?.createdBy || !currentUserId) return false;
  const creatorId =
    typeof menu.createdBy === 'object' ? menu.createdBy._id || menu.createdBy.id : menu.createdBy;
  if (!creatorId) return false;
  return String(creatorId) === String(currentUserId);
}

/**
 * Chỉ Hiệu trưởng toàn trường (`role === 'principal'` và `!isVicePrincipalUser`) hoặc Quản trị trường (`role === 'admin'`)
 * mới được phép tự duyệt thực đơn do chính mình lập (bắt buộc nhập lý do >= 20 ký tự).
 *
 * @param {string} sessionRole
 * @param {boolean} isVicePrincipalUser
 * @returns {boolean}
 */
export function canRoleSelfApproveMenuWithReason(sessionRole, isVicePrincipalUser) {
  if (sessionRole === 'admin') return true;
  if (sessionRole === 'principal' && !isVicePrincipalUser) return true;
  return false;
}
