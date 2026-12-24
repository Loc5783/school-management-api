'use strict';

/**
 * @fileoverview Hàm chuẩn hóa cách gọi tên học sinh kèm danh xưng "bé" / "Bé"
 * dùng chung cho cả Backend (Node.js CommonJS) và Frontend (Vite ESM).
 *
 * Ngăn chặn triệt để lỗi lặp tiền tố `"bé Bé Nguyễn Minh An"` hoặc `"Bé Bé Lê Hoàng Nam"`
 * khi họ tên học sinh trong DB đã có sẵn chữ `"Bé "` ở đầu (`[BUG-23]`).
 */

/**
 * Chuẩn hóa tên hiển thị của trẻ kèm tiền tố `"bé "` hoặc `"Bé "` không bao giờ bị nhân đôi.
 *
 * @param {unknown} rawName - Họ tên gốc của học sinh (VD: `"Bé Nguyễn Minh An"` hoặc `"Nguyễn Minh An"`).
 * @param {{ capitalizePrefix?: boolean, fallback?: string }} [options]
 * @returns {string} Chuỗi đã chuẩn hóa (VD: `"bé Nguyễn Minh An"` hoặc `"Bé Nguyễn Minh An"`).
 */
function formatChildLabel(rawName, options = {}) {
  const { capitalizePrefix = false, fallback = 'học sinh' } = options;
  const cleaned = String(rawName ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:bé\s+)+/i, '')
    .trim();

  if (!cleaned) return fallback;
  return `${capitalizePrefix ? 'Bé' : 'bé'} ${cleaned}`;
}

module.exports = {
  formatChildLabel
};
