'use strict';

/**
 * Sửa hồ sơ Tổ Bếp đã bị tự ghi "Đủ điều kiện sức khỏe" / "ATTP hợp lệ" khi chưa có giấy tờ
 * (lỗi mặc định cũ của schema KitchenStaff & đồng bộ từ Nhân sự).
 *
 * Mặc định chỉ chạy thử (dry-run) và in danh sách sẽ sửa. Thêm `--apply` để ghi.
 *   MONGODB_URI=mongodb://127.0.0.1:27017/<db> node src/scripts/migrateKitchenStaffCompliance.js [--apply]
 */

require('dotenv').config();
const mongoose = require('mongoose');
const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const {
    evaluateKitchenStaffCompliance,
    HEALTH_FIT_RESULT_VI
} = require('../services/kitchenStaffComplianceService');

const APPLY = process.argv.includes('--apply');

const run = async () => {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('Thiếu MONGODB_URI');
    await mongoose.connect(uri);
    const nowDate = new Date();
    const staffList = await KitchenStaff.find({}).lean();
    const ops = [];

    for (const staff of staffList) {
        const compliance = evaluateKitchenStaffCompliance(staff, nowDate);
        const certOk = ['valid', 'expiring_soon'].includes(compliance.foodSafety.status);
        const healthHasDocs = compliance.healthCheck.status !== 'missing';
        const $set = {};
        if (Boolean(staff.foodSafetyCert?.isValid) !== certOk) $set['foodSafetyCert.isValid'] = certOk;
        const expectedResult = healthHasDocs ? HEALTH_FIT_RESULT_VI : '';
        if ((staff.healthCheck?.result || '') !== expectedResult) $set['healthCheck.result'] = expectedResult;
        if (Object.keys($set).length) {
            ops.push({ updateOne: { filter: { _id: staff._id }, update: { $set } } });
            console.log(`${APPLY ? 'SỬA' : 'SẼ SỬA'} ${staff.fullName} (${staff.staffCode}) -> ${JSON.stringify($set)}`);
        }
    }

    if (APPLY && ops.length) await KitchenStaff.bulkWrite(ops, { ordered: false });
    console.log(`${APPLY ? 'Đã sửa' : 'Chạy thử: cần sửa'} ${ops.length}/${staffList.length} hồ sơ Tổ Bếp.`);
};

run()
    .catch((err) => { console.error(err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
