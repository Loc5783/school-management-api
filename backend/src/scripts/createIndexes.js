'use strict';

/**
 * @fileoverview Script đồng bộ toàn bộ Index chuẩn Multi-Tenant (`{ tenantId: 1, ... }`) trên toàn hệ thống.
 * Ủy quyền trực tiếp cho `ensureMultiTenantIndexes` để tuyệt đối không tạo nhầm unique index toàn cục không có `tenantId`.
 */

require('dotenv').config();
const mongoose = require('mongoose');
const { ensureMultiTenantIndexes } = require('../services/multiTenantIndexService');

const run = async () => {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/school_management';
    await mongoose.connect(uri);
    console.log('✅ Đã kết nối MongoDB, bắt đầu đồng bộ Index chuẩn Multi-Tenant...');
    await ensureMultiTenantIndexes(mongoose.connection.db);
    console.log('🎉 Hoàn tất đồng bộ toàn bộ Index chuẩn Multi-Tenant!');
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ Lỗi khi đồng bộ Index:', err);
    process.exit(1);
  }
};

run();
