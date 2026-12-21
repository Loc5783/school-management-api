'use strict';

/**
 * @fileoverview Bộ đệm kết quả tính toán hồ sơ dinh dưỡng khoa học của món ăn (`enrichDishScientificProfile`).
 *
 * Lý do tối ưu:
 * - Mỗi lần Bếp trưởng, Hiệu trưởng hoặc Giáo viên mở danh sách 220+ món ăn chuẩn Bộ Y tế (`GET /api/nutrition/dishes`),
 *   hàm `enrichDishScientificProfile` phải quét biểu thức chính quy trên nguyên liệu, vi chất, nhóm đạm và tương kỵ.
 * - Khóa bộ đệm gắn trực tiếp với `${_id}:${updatedAtMs}` nên khi món ăn được chỉnh sửa (`updatedAt` đổi mới),
 *   hệ thống tự động tính lại bản mới mà không bao giờ trả dữ liệu cũ (0% stale cache).
 */

const MAX_DISH_PROFILE_CACHE = 1500;
const dishProfileCache = new Map();

/**
 * Trả về bản sao an toàn của món ăn đã được bổ sung thông số khoa học từ bộ đệm (hoặc tính mới nếu chưa có).
 *
 * @param {object} rawDish - Bản ghi món ăn `.lean()` từ MongoDB
 * @param {(dish: object) => object} enrichFn - Hàm `enrichDishScientificProfile` gốc
 * @returns {object}
 */
const enrichDishCached = (rawDish, enrichFn) => {
  if (!rawDish || typeof enrichFn !== 'function') return rawDish;
  if (!rawDish._id) return enrichFn(rawDish);

  const updatedStamp = rawDish.updatedAt ? new Date(rawDish.updatedAt).getTime() : 0;
  const cacheKey = `${String(rawDish._id)}:${updatedStamp}:${rawDish.calories || 0}:${(rawDish.ingredients || []).length}`;

  const cached = dishProfileCache.get(cacheKey);
  if (cached) {
    return { ...cached };
  }

  const enriched = enrichFn(rawDish);
  if (dishProfileCache.size >= MAX_DISH_PROFILE_CACHE) {
    const oldestKey = dishProfileCache.keys().next().value;
    if (oldestKey !== undefined) dishProfileCache.delete(oldestKey);
  }
  dishProfileCache.set(cacheKey, enriched);
  return { ...enriched };
};

/**
 * Xóa bộ đệm hồ sơ món ăn (dùng khi chạy seed lại toàn bộ thư viện dinh dưỡng nền tảng).
 */
const clearDishProfileCache = () => {
  dishProfileCache.clear();
};

module.exports = {
  enrichDishCached,
  clearDishProfileCache
};
