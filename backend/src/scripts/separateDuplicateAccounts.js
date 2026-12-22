'use strict';

/**
 * @fileoverview Script CLI Rà soát & Tách Tài khoản Trùng lặp Giữa Các Trường (`separateDuplicateAccounts.js`).
 *
 * Cách chạy an toàn trên máy chủ Production / Docker:
 * - Bước 1 (Chạy thử — mặc định KHÔNG ghi DB):
 *     node src/scripts/separateDuplicateAccounts.js --dry-run
 * - Bước 2 (Sau khi kiểm tra danh sách, sao lưu tự động & tách các username trùng):
 *     node src/scripts/separateDuplicateAccounts.js --apply
 */

const fs = require('fs');
const path = require('path');
require('../config/loadEnv');
const mongoose = require('mongoose');
const connectDB = require('../config/database');
const User = require('../models/zone1_system/User');
const {
  scanCrossSchoolAccountDuplicates,
  separateCrossSchoolDuplicateUsernames
} = require('../services/crossSchoolDuplicateSeparationService');

(async () => {
  const args = process.argv.slice(2);
  const shouldApply = args.includes('--apply');
  const isDryRun = !shouldApply;

  await connectDB();
  try {
    const preview = await scanCrossSchoolAccountDuplicates();
    console.log('===================================================================');
    console.log(`KINDEXA — KIỂM TRA & TÁCH TÀI KHOẢN TRÙNG LIÊN TRƯỜNG (${isDryRun ? 'DRY-RUN' : 'APPLY'})`);
    console.log('===================================================================');
    console.log(`- Nhóm trùng Tên đăng nhập (@username): ${preview.counts.usernames}`);
    console.log(`- Số tài khoản đề xuất tách tên mới   : ${preview.counts.totalRenameProposals}`);
    console.log(`- Nhóm trùng Email liên trường        : ${preview.counts.emails}`);
    console.log(`- Nhóm trùng SĐT nhân sự liên trường  : ${preview.counts.staffPhones}`);

    if (preview.renameProposals.length > 0) {
      console.log('\n[1] DANH SÁCH ĐỀ XUẤT TÁCH TÊN ĐĂNG NHẬP:');
      for (const p of preview.renameProposals) {
        console.log(`  • [${p.schoolCode}] ${p.fullName} (${p.role}): @${p.oldUsername}  -->  @${p.newUsername}`);
      }
    }

    if (preview.duplicateEmails.length > 0) {
      console.log('\n[2] CẢNH BÁO EMAIL ĐANG TRÙNG GIỮA CÁC TRƯỜNG (CẦN XÁC NHẬN ĐỔI):');
      for (const grp of preview.duplicateEmails) {
        const desc = grp.records.map((r) => `[${r.schoolCode}] ${r.fullName} (${r.username})`).join(' | ');
        console.log(`  • ${grp.email}: ${desc}`);
      }
    }

    if (preview.duplicateStaffPhones.length > 0) {
      console.log('\n[3] CẢNH BÁO SĐT NHÂN SỰ ĐANG TRÙNG GIỮA CÁC TRƯỜNG (CẦN XÁC NHẬN ĐỔI):');
      for (const grp of preview.duplicateStaffPhones) {
        const desc = grp.records.map((r) => `[${r.schoolCode}] ${r.fullName} (${r.identifier})`).join(' | ');
        console.log(`  • ${grp.phone}: ${desc}`);
      }
    }

    if (isDryRun) {
      console.log('\nℹ️  Chế độ --dry-run: Chưa thực hiện bất kỳ thay đổi nào vào MongoDB.');
      if (preview.renameProposals.length > 0) {
        console.log('👉 Để áp dụng tách tên đăng nhập (kèm tạo bản sao lưu JSON tự động), chạy thêm cờ: --apply');
      }
      return;
    }

    if (preview.renameProposals.length === 0) {
      console.log('\n✅ Không có tên đăng nhập nào bị trùng cần tách.');
      return;
    }

    // Sao lưu toàn bộ bản ghi User sẽ đổi ra file JSON trước khi ghi DB
    const targetIds = preview.renameProposals.map((p) => p.accountId);
    const backupUsers = await User.find({ _id: { $in: targetIds } }).select('-passwordHash').lean();
    const backupDir = path.resolve(__dirname, '../../backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(backupDir, `duplicate_accounts_backup_${Date.now()}.json`);
    fs.writeFileSync(
      backupFile,
      JSON.stringify({ createdAt: new Date().toISOString(), proposals: preview.renameProposals, users: backupUsers }, null, 2),
      'utf8'
    );
    console.log(`\n💾 Đã sao lưu ${backupUsers.length} bản ghi trước khi tách tại: ${backupFile}`);

    const applied = await separateCrossSchoolDuplicateUsernames({ dryRun: false });
    console.log(`✅ Đã tách thành công ${applied.appliedCount} tài khoản trùng tên đăng nhập!`);
  } finally {
    await mongoose.disconnect();
  }
})().catch((err) => {
  console.error('❌ Lỗi khi chạy script tách tài khoản trùng:', err);
  process.exit(1);
});
