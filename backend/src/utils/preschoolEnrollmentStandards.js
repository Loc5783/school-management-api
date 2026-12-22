'use strict';

/**
 * @fileoverview [P1-7] Cầu nối CommonJS phía Backend cho bộ tiêu chuẩn độ tuổi & sĩ số lớp học mầm non,
 * tương thích cả cấu trúc local (`backend/src`) và container Docker Production (`/app/src`).
 */

const { loadSharedModule } = require('./loadSharedModule');

module.exports = loadSharedModule('preschoolEnrollmentStandards.js');
