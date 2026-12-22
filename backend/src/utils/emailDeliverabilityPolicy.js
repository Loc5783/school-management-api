'use strict';

/**
 * @fileoverview [P3-13] Cầu nối CommonJS phía Backend cho chính sách đánh giá tên miền Email hệ thống (`SPF/DKIM/DMARC`),
 * tương thích cả cấu trúc local (`backend/src`) và container Docker Production (`/app/src`).
 */

const { loadSharedModule } = require('./loadSharedModule');

module.exports = loadSharedModule('emailDeliverabilityPolicy.js');
