'use strict';

/**
 * @fileoverview [P1-10] Cầu nối CommonJS phía Backend cho bộ định dạng Ngày – Giờ chuẩn `Asia/Ho_Chi_Minh`,
 * tương thích cả cấu trúc local (`backend/src`) và container Docker Production (`/app/src`).
 */

const { loadSharedModule } = require('./loadSharedModule');

module.exports = loadSharedModule('vietnamTimeFormatter.js');
