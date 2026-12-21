'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Cầu nối nạp module chuẩn hóa dùng chung `shared/healthDeclarationNormalizer.js`
 * tương thích cả cấu trúc thư mục local (`backend/src/utils -> ../../../shared`)
 * và cấu trúc container Production Docker (`/app/src/utils -> ../../shared`).
 */
const localSharedPath = path.resolve(__dirname, '../../../shared/healthDeclarationNormalizer.js');
const dockerSharedPath = path.resolve(__dirname, '../../shared/healthDeclarationNormalizer.js');

module.exports = fs.existsSync(localSharedPath)
  ? require(localSharedPath)
  : require(dockerSharedPath);
