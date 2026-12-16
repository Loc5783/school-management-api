'use strict';

/**
 * @fileoverview Lớp vỏ chuyển tiếp tương thích ngược (`@deprecated` — đã chuyển sang `src/modules/cashbook`).
 * Giữ lại cổng re-export mỏng để các bài kiểm thử tích hợp cũ không bị gãy đường dẫn `require`.
 */

module.exports = require('../modules/cashbook');
