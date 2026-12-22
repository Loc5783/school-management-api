'use strict';

/**
 * @fileoverview Bộ nạp module dùng chung `shared/<fileName>` an toàn trên cả 2 môi trường:
 * - Môi trường phát triển / Jest local: `backend/src/utils -> ../../../shared/<fileName>`
 * - Môi trường container Production Docker (`WORKDIR /app`): `/app/src/utils -> ../../shared/<fileName>`
 */

const fs = require('fs');
const path = require('path');

/**
 * Nạp một file CommonJS từ thư mục gốc `shared/`.
 *
 * @param {string} fileName Tên file trong thư mục `shared/` (ví dụ `'vietnamTimeFormatter.js'`)
 * @returns {any}
 */
function loadSharedModule(fileName) {
  const cleanName = fileName.endsWith('.js') ? fileName : `${fileName}.js`;
  const localPath = path.resolve(__dirname, '../../../shared', cleanName);
  if (fs.existsSync(localPath)) {
    return require(localPath);
  }
  const dockerPath = path.resolve(__dirname, '../../shared', cleanName);
  return require(dockerPath);
}

module.exports = {
  loadSharedModule
};
