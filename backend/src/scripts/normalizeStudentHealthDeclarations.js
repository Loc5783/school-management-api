'use strict';

/**
 * @fileoverview Script chuẩn hóa dữ liệu Dị ứng, Bệnh lý & Chế độ ăn cũ của Học sinh — [P0-1].
 *
 * Tuân thủ nghiêm ngặt Quy tắc vận hành:
 * - Mặc định chạy chế độ `--dry-run` (100% chỉ đọc, in danh sách bản ghi sẽ đổi, KHÔNG ghi DB).
 * - Tuyệt đối KHÔNG tự ý xóa/đổi các bản ghi có giá trị y tế/dị ứng mơ hồ ("?", "Chưa rõ", "Đang hỏi"...);
 *   tách riêng ra bảng `ambiguousRecords` để người có trách nhiệm xác nhận.
 * - Khi được duyệt chạy `--apply`, tự động xuất file sao lưu JSON đầy đủ trước khi cập nhật.
 *
 * Cách chạy:
 *   node src/scripts/normalizeStudentHealthDeclarations.js --dry-run
 *   node src/scripts/normalizeStudentHealthDeclarations.js --dry-run --out=dry_run_p0_1.json
 *   node src/scripts/normalizeStudentHealthDeclarations.js --apply
 */

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const Student = require('../models/zone3_school/Student');
const Tenant = require('../models/zone1_system/Tenant');
const {
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration,
  normalizeDietaryDeclaration
} = require('../utils/healthDeclarationNormalizer');

/**
 * Phân tích danh sách hồ sơ học sinh và tách thành 2 nhóm:
 * - `changesToApply`: Các bản ghi chứa giá trị phủ định rõ ràng ("Không", "Ko", "N/A", "-"...) cần làm sạch.
 * - `ambiguousRecords`: Các bản ghi có giá trị mơ hồ cần người có trách nhiệm xác nhận thủ công (KHÔNG tự sửa).
 *
 * @param {Array<object>} students
 * @param {Map<string, object>} [tenantMap]
 * @returns {{ changesToApply: Array<object>, ambiguousRecords: Array<object> }}
 */
const analyzeStudentHealthMigration = (students = [], tenantMap = new Map()) => {
  const changesToApply = [];
  const ambiguousRecords = [];

  for (const st of students) {
    const tenantInfo = st.tenantId ? tenantMap.get(String(st.tenantId)) : null;
    const schoolLabel = tenantInfo
      ? `${tenantInfo.name} (${tenantInfo.code})`
      : String(st.tenantId || 'LEGACY');

    const stored = st.healthDeclarations || {};
    const normAllergy = normalizeAllergiesDeclaration(st.allergies, {
      declaredStatus: stored.allergyStatus
    });
    const normMedical = normalizeMedicalDeclaration(st.disease, {
      declaredStatus: stored.medicalStatus
    });
    const normDietary = normalizeDietaryDeclaration(st, {
      declaredStatus: stored.dietaryStatus
    });

    const ambiguousTokens = [
      ...normAllergy.ambiguousItems.map((x) => `Dị ứng: "${x}"`),
      ...normMedical.ambiguousItems.map((x) => `Bệnh lý: "${x}"`)
    ];

    if (ambiguousTokens.length > 0) {
      ambiguousRecords.push({
        studentId: String(st._id),
        tenantId: st.tenantId ? String(st.tenantId) : null,
        school: schoolLabel,
        studentCode: st.studentCode || '',
        fullName: st.fullName || '',
        className: st.className || '',
        ambiguousTokens,
        currentAllergies: st.allergies || [],
        currentDisease: st.disease || {}
      });
      continue;
    }

    const oldAllergiesJson = JSON.stringify(
      (st.allergies || []).map((a) => ({
        allergen: a?.allergen || '',
        severity: a?.severity || 'moderate',
        note: a?.note || ''
      }))
    );
    const newAllergiesJson = JSON.stringify(normAllergy.allergies);

    const oldDiseaseObj = st.disease || {};
    const oldDiseaseComparable = {
      name: oldDiseaseObj.name || '',
      description: oldDiseaseObj.description || '',
      medication: oldDiseaseObj.medication || '',
      note: oldDiseaseObj.note || ''
    };
    const newDiseaseComparable = {
      name: normMedical.disease.name || '',
      description: normMedical.disease.description || '',
      medication: normMedical.disease.medication || '',
      note: normMedical.disease.note || ''
    };
    const diseaseChanged =
      JSON.stringify(oldDiseaseComparable) !== JSON.stringify(newDiseaseComparable);

    const dietaryNoteChanged = String(st.dietaryNote || '') !== normDietary.dietaryNote;
    const nextHealthDeclarations = {
      allergyStatus: normAllergy.status,
      medicalStatus: normMedical.status,
      dietaryStatus: normDietary.status
    };
    const statusChanged =
      stored.allergyStatus !== nextHealthDeclarations.allergyStatus ||
      stored.medicalStatus !== nextHealthDeclarations.medicalStatus ||
      stored.dietaryStatus !== nextHealthDeclarations.dietaryStatus;

    if (oldAllergiesJson !== newAllergiesJson || diseaseChanged || dietaryNoteChanged || statusChanged) {
      changesToApply.push({
        studentId: String(st._id),
        tenantId: st.tenantId ? String(st.tenantId) : null,
        school: schoolLabel,
        studentCode: st.studentCode || '',
        fullName: st.fullName || '',
        className: st.className || '',
        before: {
          allergies: st.allergies || [],
          disease: st.disease || {},
          dietaryNote: st.dietaryNote || '',
          healthDeclarations: st.healthDeclarations || null
        },
        after: {
          allergies: normAllergy.allergies,
          disease: normMedical.disease,
          dietaryNote: normDietary.dietaryNote,
          healthDeclarations: nextHealthDeclarations
        }
      });
    }
  }

  return { changesToApply, ambiguousRecords };
};

const runCli = async () => {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const outArg = args.find((a) => a.startsWith('--out='));
  const tenantArg = args.find((a) => a.startsWith('--tenant='));

  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('[P0-1] Thiếu biến môi trường MONGODB_URI. Dừng thực thi an toàn.');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  try {
    const tenants = await Tenant.find({}).select('_id name code').lean();
    const tenantMap = new Map(tenants.map((t) => [String(t._id), t]));

    const query = {};
    if (tenantArg) {
      const targetVal = tenantArg.split('=')[1]?.trim();
      const matchedTenant = tenants.find(
        (t) => String(t._id) === targetVal || String(t.code).toUpperCase() === String(targetVal).toUpperCase()
      );
      if (!matchedTenant) {
        console.error(`[P0-1] Không tìm thấy trường khớp "${targetVal}".`);
        process.exit(1);
      }
      query.tenantId = matchedTenant._id;
    }

    const students = await Student.find(query)
      .select('_id tenantId studentCode fullName className allergies disease dietaryRestrictions dietaryNote foodTexture mealProvisionMode healthDeclarations')
      .lean();

    const { changesToApply, ambiguousRecords } = analyzeStudentHealthMigration(students, tenantMap);
    const report = {
      generatedAt: new Date().toISOString(),
      mode: isApply ? 'APPLY' : 'DRY_RUN',
      totalScanned: students.length,
      willUpdateCount: changesToApply.length,
      ambiguousSkipCount: ambiguousRecords.length,
      ambiguousRecords,
      changesToApply
    };

    console.log('================================================================');
    console.log(`[P0-1] CHẾ ĐỘ: ${report.mode} | Đã quét: ${report.totalScanned} hồ sơ học sinh`);
    console.log(`- Sẽ chuẩn hóa tự động : ${report.willUpdateCount} hồ sơ`);
    console.log(`- Giá trị mơ hồ (GIỮ NGUYÊN chờ xác nhận): ${report.ambiguousSkipCount} hồ sơ`);
    console.log('================================================================');

    changesToApply.slice(0, 30).forEach((item, idx) => {
      console.log(
        `${idx + 1}. [${item.school}] ${item.studentCode} - ${item.fullName} (${item.className}): ` +
        `Dị ứng ${JSON.stringify(item.before.allergies)} -> ${JSON.stringify(item.after.allergies)} (${item.after.healthDeclarations.allergyStatus}) | ` +
        `Bệnh lý ${JSON.stringify(item.before.disease)} -> ${JSON.stringify(item.after.disease)} (${item.after.healthDeclarations.medicalStatus})`
      );
    });
    if (changesToApply.length > 30) {
      console.log(`... và ${changesToApply.length - 30} hồ sơ khác (xem chi tiết trong file JSON xuất ra).`);
    }

    if (ambiguousRecords.length > 0) {
      console.log('\n[!] DANH SÁCH GIÁ TRỊ MƠ HỒ CẦN NGƯỜI CÓ TRÁCH NHIỆM XÁC NHẬN (KHÔNG TỰ SỬA):');
      ambiguousRecords.forEach((amb, idx) => {
        console.log(`${idx + 1}. [${amb.school}] ${amb.studentCode} - ${amb.fullName}: ${amb.ambiguousTokens.join('; ')}`);
      });
    }

    if (outArg) {
      const outPath = path.resolve(process.cwd(), outArg.split('=')[1]);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      console.log(`\n[P0-1] Đã xuất báo cáo chi tiết tại: ${outPath}`);
    }

    if (isApply && changesToApply.length > 0) {
      const backupDir = path.resolve(__dirname, '../../backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const backupFile = path.join(backupDir, `p0_1_student_health_backup_${Date.now()}.json`);
      fs.writeFileSync(backupFile, JSON.stringify(changesToApply, null, 2), 'utf8');
      console.log(`[P0-1] Đã sao lưu toàn bộ ${changesToApply.length} bản ghi gốc tại: ${backupFile}`);

      const ops = changesToApply.map((item) => ({
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(item.studentId) },
          update: {
            $set: {
              allergies: item.after.allergies,
              disease: item.after.disease,
              dietaryNote: item.after.dietaryNote,
              healthDeclarations: item.after.healthDeclarations
            }
          }
        }
      }));
      const res = await Student.collection.bulkWrite(ops, { ordered: false });
      console.log(`[P0-1] Đã cập nhật thành công ${res.modifiedCount} hồ sơ học sinh.`);
    } else if (!isApply) {
      console.log('\n[DRY-RUN] Chưa ghi bất kỳ thay đổi nào vào MongoDB. Chờ duyệt trước khi chạy --apply.');
    }
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[P0-1] Lỗi chạy script:', err);
    process.exit(1);
  });
}

module.exports = { analyzeStudentHealthMigration };
