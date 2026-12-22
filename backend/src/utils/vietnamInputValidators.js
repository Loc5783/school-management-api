'use strict';

/**
 * @fileoverview [P1-12] Cầu nối CommonJS cho bộ kiểm duyệt dữ liệu nhập tiếng Việt (`shared/vietnamInputValidators.js`),
 * tương thích cả cấu trúc local (`backend/src`) và container Docker Production (`/app/src`).
 */

const { loadSharedModule } = require('./loadSharedModule');

module.exports = loadSharedModule('vietnamInputValidators.js');
