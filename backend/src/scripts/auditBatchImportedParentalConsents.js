'use strict';

/**
 * @fileoverview Script Kiểm toán & Chuẩn hóa (Dry-run mặc định) Dữ liệu Đồng thuận Trẻ em — [P0-7].
 *
 * Phát hiện các hồ sơ học sinh bị đánh dấu `parentalConsent.consented = true` hàng loạt khi nhập Excel cũ
 * (`consentMethod === 'excel_batch_verified'` hoặc `consentedByName` trùng với tài khoản Ban Giám hiệu / Nhân sự
 * thay vì Cha/Mẹ của trẻ) để liệt kê cho Quản trị trường phê duyệt trước khi chuyển về `consented: false`
 * ("Chưa thu bằng chứng đồng thuận riêng").
 *
 * Cách chạy an toàn (mặc định Dry-run, KHÔNG sửa DB):
 *   node backend/src/scripts/auditBatchImportedParentalConsents.js --dry-run [--out <duong-dan-json>]
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const Student = require('../models/zone3_school/Student');
const User = require('../models/zone1_system/User');

const runParentalConsentAudit = async ({ apply = false } = {}) => {
  const consentedStudents = await Student.find({ 'parentalConsent.consented': true })
    .select('_id tenantId studentCode fullName className parents parentalConsent')
    .lean();

  const staffUserIds = [
    ...new Set(
      consentedStudents
        .map((s) => s.parentalConsent?.consentedByUserId)
        .filter((id) => id && mongoose.isValidObjectId(id))
        .map(String)
    )
  ];

  const staffUsers = staffUserIds.length > 0
    ? await User.find({ _id: { $in: staffUserIds }, role: { $ne: 'parent' } })
        .select('_id username role profile.fullName')
        .lean()
    : [];
  const staffMap = new Map(staffUsers.map((u) => [String(u._id), u]));

  const batchStampedRecords = [];

  for (const st of consentedStudents) {
    const pc = st.parentalConsent || {};
    const parentNames = new Set(
      (st.parents || []).map((p) => String(p?.fullName || '').trim().toLowerCase()).filter(Boolean)
    );
    const staffActor = pc.consentedByUserId ? staffMap.get(String(pc.consentedByUserId)) : null;
    const isBatchExcel = pc.consentMethod === 'excel_batch_verified';
    const stampedWithStaffInsteadOfParent =
      Boolean(staffActor) &&
      !pc.guardianName &&
      (!pc.consentedByName || !parentNames.has(String(pc.consentedByName).trim().toLowerCase()));

    if (isBatchExcel || stampedWithStaffInsteadOfParent) {
      batchStampedRecords.push({
        studentId: String(st._id),
        tenantId: st.tenantId ? String(st.tenantId) : null,
        studentCode: st.studentCode || '',
        fullName: st.fullName || '',
        className: st.className || '',
        currentConsentMethod: pc.consentMethod || '',
        currentConsentedByName: pc.consentedByName || '',
        staffRole: staffActor?.role || '',
        primaryParentInProfile: st.parents?.[0]?.fullName || '',
        proposedAction: 'Chuyển consented -> false ("Chưa thu bằng chứng đồng thuận của Cha/Mẹ") chờ xác nhận phiếu ký thực tế'
      });
    }
  }

  let modifiedCount = 0;
  if (apply && batchStampedRecords.length > 0) {
    const ids = batchStampedRecords.map((r) => new mongoose.Types.ObjectId(r.studentId));
    const res = await Student.updateMany(
      { _id: { $in: ids } },
      {
        $set: {
          'parentalConsent.consented': false,
          'parentalConsent.guardianName': '',
          'parentalConsent.guardianRelationship': '',
          'parentalConsent.consentMethod': '',
          'parentalConsent.consentedAt': null
        }
      }
    );
    modifiedCount = res.modifiedCount || 0;
  }

  return {
    auditedAt: new Date().toISOString(),
    mode: apply ? 'APPLY' : 'DRY_RUN',
    totalConsentedChecked: consentedStudents.length,
    batchOrStaffStampedCount: batchStampedRecords.length,
    modifiedCount,
    sampleRecords: batchStampedRecords.slice(0, 50),
    allRecords: batchStampedRecords
  };
};

if (require.main === module) {
  const apply = process.argv.includes('--apply') && process.argv.includes('--confirm-approved');
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/school_management';

  mongoose
    .connect(uri)
    .then(async () => {
      const report = await runParentalConsentAudit({ apply });
      const outIdx = process.argv.indexOf('--out');
      if (outIdx !== -1 && process.argv[outIdx + 1]) {
        const outPath = path.resolve(process.argv[outIdx + 1]);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      process.stdout.write(
        `[P0-7 ${report.mode}] Đã kiểm tra ${report.totalConsentedChecked} hồ sơ có cờ consented=true -> ` +
          `Phát hiện ${report.batchOrStaffStampedCount} hồ sơ gán đồng thuận theo lô Excel / tài khoản nhân sự.\n`
      );
      await mongoose.disconnect();
    })
    .catch((err) => {
      process.stderr.write(`Lỗi chạy kiểm toán P0-7: ${err.message}\n`);
      process.exit(1);
    });
}

module.exports = {
  runParentalConsentAudit
};
