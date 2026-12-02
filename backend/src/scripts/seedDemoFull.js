'use strict';

/**
 * @fileoverview Điểm vào thống nhất cho lệnh `npm run seed:demo` và Docker Bootstrap (`dockerBootstrapDb.js`),
 * ủy quyền trực tiếp sang kịch bản tái tạo bộ dữ liệu vận hành thực tế 6 tháng đa trường (`seedRealistic6Months.js`).
 */

const mongoose = require('mongoose');
const { runRealisticSeed } = require('./seedRealistic6Months');

runRealisticSeed()
  .catch((err) => {
    console.error('❌ Lỗi khi khởi tạo bộ dữ liệu mẫu 6 tháng:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
