'use strict';

/**
 * @fileoverview Khởi tạo Lớp học (1 GV chính + 1-2 GV phụ), Tài khoản Phụ huynh và Hồ sơ Học sinh
 * (đang theo học + khóa cựu học sinh đã tốt nghiệp 2025-2026) (`seedSchoolCore.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const mongoose = require('mongoose');
const User = require('../../models/zone1_system/User');
const Classroom = require('../../models/zone3_school/Classroom');
const Student = require('../../models/zone3_school/Student');
const StudentCodeCounter = require('../../models/zone3_school/StudentCodeCounter');
const { seedTenantAndStaff } = require('./seedStaffFactory');
const {
  pad2,
  ROLE_PERMISSION_NAMES,
  NICKNAMES,
  BLOOD_TYPES,
  AGE_TEMPLATES,
  genPersonName,
  getSchoolYearForDate,
  bulkInsertChunks
} = require('./seedCatalogData');

const ALLERGY_SAMPLES = [
  { allergen: 'Hải sản có vỏ (Tôm, cua)', severity: 'moderate', note: 'Nổi mẩn đỏ quanh miệng nếu ăn tôm biển' },
  { allergen: 'Đậu phộng (Lạc)', severity: 'severe', note: 'Tuyệt đối tránh bơ đậu phộng và hạt lạc' },
  { allergen: 'Lòng trắng trứng gà', severity: 'mild', note: 'Ưu tiên thay bằng thịt bằm hấp mềm' }
];

async function seedSchoolCoreEntities({ spec, schoolIdx, passwordHash, plainPassword, permMap, todayKey, activeMonths, preservedAccounts }) {
  const now = new Date();
  const currentSchoolYear = getSchoolYearForDate(todayKey);
  const staffCore = await seedTenantAndStaff({
    spec,
    schoolIdx,
    passwordHash,
    plainPassword,
    permMap,
    activeMonths,
    preservedAccounts
  });

  const {
    tenant,
    campuses,
    schoolCreatedAt,
    encryptedPassword,
    usersByKey,
    employeesByKey,
    staffUserDocs,
    employeeDocs,
    nextEmpSeq
  } = staffCore;

  // 1. Khởi tạo Lớp học: Mỗi lớp có 1 Giáo viên Chủ nhiệm + 1–2 Giáo viên Phụ lớp / Bảo mẫu
  const classroomDocs = [];
  const classMetas = [];
  for (let c = 0; c < spec.classCount; c += 1) {
    const tpl = AGE_TEMPLATES[c % AGE_TEMPLATES.length];
    const cp = campuses[c % campuses.length];
    const groupLetter = String.fromCharCode(65 + Math.floor(c / AGE_TEMPLATES.length));
    const className = `${tpl.prefix}${groupLetter}${c >= 15 ? c - 13 : ''}`;
    const homeroom = usersByKey[`homeroom_${c}`];
    const assistant1 = usersByKey[`assistant_${c}`];
    const assistant2 = c % 3 === 0 && spec.classCount > 2 ? usersByKey[`assistant_${(c + 1) % spec.classCount}`] : null;
    const assistants = [
      assistant1,
      ...(assistant2 && assistant2.campusScope === assistant1.campusScope ? [assistant2] : [])
    ];

    const cDoc = {
      _id: new mongoose.Types.ObjectId(),
      tenantId: tenant._id,
      name: className,
      fullName: `${tpl.title} - Lớp ${className}`,
      ageGroup: tpl.ageGroup,
      campus: cp.name,
      campusCode: cp.code,
      maxSize: Math.max(tpl.maxSize, spec.studentsPerClass + 2),
      requiredTeachers: 1 + assistants.length,
      schoolYear: currentSchoolYear,
      status: 'active',
      homeroomTeacherId: homeroom._id,
      teachers: [
        { teacherId: homeroom._id, teacherName: homeroom.profile.fullName, role: 'homeroom', assignedAt: schoolCreatedAt },
        ...assistants.map((a) => ({ teacherId: a._id, teacherName: a.profile.fullName, role: 'support', assignedAt: schoolCreatedAt }))
      ],
      statistics: {
        currentStudents: spec.studentsPerClass,
        male: Math.ceil(spec.studentsPerClass / 2),
        female: Math.floor(spec.studentsPerClass / 2)
      },
      createdAt: schoolCreatedAt
    };
    classroomDocs.push(cDoc);
    classMetas.push({ doc: cDoc, tpl, homeroom, cp });
  }
  await bulkInsertChunks(Classroom, classroomDocs);

  // 2. Học sinh đang học + Cựu học sinh đã tốt nghiệp + Tài khoản Phụ huynh
  const parentPermIds = (ROLE_PERMISSION_NAMES.parent || []).map((n) => permMap[n]).filter(Boolean);
  const parentUserDocs = [];
  const studentDocs = [];
  const enrolledEntries = [];
  let nextStuCode = nextEmpSeq + 10;
  let parentSeq = 1;
  const growthMonths = activeMonths.filter((_, idx) => idx % 3 === 0 || idx >= activeMonths.length - 4);
  let sharedSiblingParent = null;

  for (let c = 0; c < classMetas.length; c += 1) {
    const { doc: cls, tpl, homeroom, cp } = classMetas[c];
    for (let s = 0; s < spec.studentsPerClass; s += 1) {
      const stuId = new mongoose.Types.ObjectId();
      const codeStr = String(nextStuCode++);
      const isFemale = (c + s) % 2 === 0;
      const fullName =
        spec.useBareLoginAliases && c === 2 && s === 0
          ? 'Trần Gia Hân'
          : genPersonName(schoolIdx * 997 + c * 37 + s * 13, isFemale ? 'female' : 'male');

      let pUser = null;
      if (s === 1 && sharedSiblingParent) {
        pUser = sharedSiblingParent;
        pUser.parentInfo.studentIds.push(stuId);
      } else {
        const pUsername =
          spec.useBareLoginAliases && parentSeq === 1 ? 'parent' : `ph_${spec.shortTag}_${String(parentSeq).padStart(3, '0')}`;
        parentSeq += 1;
        pUser = {
          _id: new mongoose.Types.ObjectId(),
          tenantId: tenant._id,
          username: pUsername,
          passwordHash,
          role: 'parent',
          permissions: parentPermIds,
          profile: {
            fullName: spec.useBareLoginAliases && pUsername === 'parent' ? 'Chị Trần Thị Ngọc' : `PH bé ${fullName}`,
            gender: isFemale ? 'female' : 'male',
            phone: `093${pad2(schoolIdx + 10)}${String(10000 + parentSeq).slice(-5)}`,
            email: `${pUsername}@family.kindexa.vn`,
            address: cp.address,
            ethnicity: 'Kinh'
          },
          parentInfo: { studentIds: [stuId] },
          status: 'active',
          handoverSlip: {
            issuedAt: schoolCreatedAt,
            issuedByName: 'Hệ thống Tự động',
            issueType: 'auto_parent',
            encryptedPassword,
            passwordChangedByUser: false
          },
          createdAt: schoolCreatedAt,
          updatedAt: now
        };
        parentUserDocs.push(pUser);
        if (s === 0 && c % 4 === 0) sharedSiblingParent = pUser;
      }

      const growthRecords = spec.isFlagship
        ? growthMonths.map((mObj, gIdx) => {
            const w = Number((tpl.w0 + gIdx * 0.25 + (s % 3) * 0.2).toFixed(1));
            const h = Number((tpl.h0 + gIdx * 0.7 + (s % 3) * 0.6).toFixed(1));
            return {
              month: mObj.ym,
              measuredAt: mObj.tenthDayDate,
              weightKg: w,
              heightCm: h,
              bmi: Number((w / ((h / 100) ** 2)).toFixed(1)),
              nutritionStatus: 'Phát triển bình thường',
              recordedBy: homeroom._id,
              recordedByName: homeroom.profile.fullName
            };
          })
        : [];

      const stuDoc = {
        _id: stuId,
        tenantId: tenant._id,
        studentCode: codeStr,
        identityCode: `001${tpl.birthYear}${pad2(schoolIdx)}${codeStr.padStart(4, '0')}`,
        healthInsuranceCode: `TE10126${pad2(schoolIdx)}${codeStr.padStart(5, '0')}`,
        bloodType: BLOOD_TYPES[(c + s) % BLOOD_TYPES.length],
        fullName,
        nickname: NICKNAMES[(c + s) % NICKNAMES.length],
        birthDate: new Date(Date.UTC(tpl.birthYear, (c + s) % 11, 2 + (s % 25))),
        gender: isFemale ? 'female' : 'male',
        address: cp.address,
        ethnicity: 'Kinh',
        classroomId: cls._id,
        className: cls.name,
        campus: cp.name,
        campusCode: cp.code,
        attendanceCardId: `CARD-${spec.shortTag.toUpperCase()}-${codeStr}`,
        schoolYear: currentSchoolYear,
        admissionDate: schoolCreatedAt,
        enrollmentDate: schoolCreatedAt,
        status: 'enrolled',
        parents: [{ userId: pUser._id, fullName: pUser.profile.fullName, phone: pUser.profile.phone, relationship: isFemale ? 'mother' : 'father', isPrimary: true }],
        authorizedPickers: [{ fullName: pUser.profile.fullName, phone: pUser.profile.phone, relationship: isFemale ? 'Mẹ' : 'Bố', vehicleType: 'Xe máy', isActive: true }],
        allergies: s === 0 && c < 3 ? [ALLERGY_SAMPLES[c % ALLERGY_SAMPLES.length]] : [],
        growthRecords,
        emergencyContact: { name: pUser.profile.fullName, phone: pUser.profile.phone, relationship: isFemale ? 'Mẹ' : 'Bố' },
        createdBy: usersByKey.admin._id,
        createdAt: schoolCreatedAt
      };
      studentDocs.push(stuDoc);
      enrolledEntries.push({ doc: stuDoc, classMeta: classMetas[c], parentUser: pUser });
    }
  }

  const mglMeta = classMetas.at(-1);
  for (let g = 0; g < (spec.graduatedAlumniCount || 0); g += 1) {
    const stuId = new mongoose.Types.ObjectId();
    const codeStr = String(nextStuCode++);
    const isFemale = g % 2 === 0;
    const fullName = genPersonName(schoolIdx * 1511 + g * 19, isFemale ? 'female' : 'male');
    const pUid = new mongoose.Types.ObjectId();
    const pUsername = `ph_${spec.shortTag}_cuu_${pad2(g + 1)}`;
    parentUserDocs.push({
      _id: pUid,
      tenantId: tenant._id,
      username: pUsername,
      passwordHash,
      role: 'parent',
      permissions: parentPermIds,
      profile: {
        fullName: `PH cựu HS ${fullName}`,
        gender: isFemale ? 'female' : 'male',
        phone: `097${pad2(schoolIdx + 10)}${String(20000 + g).slice(-5)}`,
        email: `${pUsername}@alumni.kindexa.vn`,
        address: spec.address,
        ethnicity: 'Kinh'
      },
      parentInfo: { studentIds: [stuId] },
      status: 'active',
      createdAt: schoolCreatedAt,
      updatedAt: now
    });
    studentDocs.push({
      _id: stuId,
      tenantId: tenant._id,
      studentCode: codeStr,
      fullName,
      birthDate: new Date(Date.UTC(2020, g % 12, 5 + (g % 20))),
      gender: isFemale ? 'female' : 'male',
      address: spec.address,
      ethnicity: 'Kinh',
      classroomId: mglMeta.doc._id,
      className: mglMeta.doc.name,
      campus: mglMeta.cp.name,
      campusCode: mglMeta.cp.code,
      schoolYear: '2025-2026',
      admissionDate: schoolCreatedAt,
      enrollmentDate: schoolCreatedAt,
      status: 'graduated',
      parents: [{ userId: pUid, fullName: `PH cựu HS ${fullName}`, phone: `097800${pad2(g)}`, relationship: 'mother', isPrimary: true }],
      createdBy: usersByKey.admin._id,
      createdAt: schoolCreatedAt
    });
  }

  await bulkInsertChunks(User, parentUserDocs);
  await bulkInsertChunks(Student, studentDocs);
  await StudentCodeCounter.create({ tenantId: tenant._id, year: 0, sequence: nextStuCode - 1 });

  return {
    tenant,
    usersByKey,
    employeesByKey,
    employeeDocs,
    staffUserDocs,
    parentUserDocs,
    classMetas,
    enrolledEntries,
    studentDocs
  };
}

module.exports = { seedSchoolCoreEntities };
