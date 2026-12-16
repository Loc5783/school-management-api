'use strict';

/**
 * @fileoverview Khởi tạo Tenant Đa Phân hiệu, Phòng ban, Tài khoản Nhân sự (`User`) và Hồ sơ Nhân sự (`Employee`)
 * tuân thủ nguyên tắc tách biệt tài khoản `admin` vận hành trường khỏi Hồ sơ HR/Chấm công (`seedStaffFactory.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const mongoose = require('mongoose');
const Tenant = require('../../models/zone1_system/Tenant');
const User = require('../../models/zone1_system/User');
const Department = require('../../models/zone2_hr/Department');
const Employee = require('../../models/zone2_hr/Employee');
const { encryptHandoverPassword } = require('../../utils/handoverCredentialCrypto');
const { startOfWorkDate } = require('../../utils/dateHelpers');
const {
  pad2,
  ROLE_PERMISSION_NAMES,
  BANK_CODES,
  AGE_TEMPLATES,
  genPersonName,
  toAsciiHolder,
  bulkInsertChunks
} = require('./seedCatalogData');

function buildStaffDefinitions(spec, campuses, schoolIdx) {
  const bare = Boolean(spec.useBareLoginAliases);
  const isHH = spec.code === 'HANGHAI-NAM';
  const sfx = spec.suffix;
  const tag = spec.shortTag;
  const uName = (bareName, hhName, defaultName) => (bare ? bareName : isHH ? hhName : defaultName);
  const mk = (key, username, role, pos, payrollRole, deptCode, fullName, gender, salary, campusIdx = 0, campusScope = undefined, customEmail = '') => ({
    key, username, role, pos, payrollRole, deptCode, fullName, gender, salary, campusIdx, campusScope, customEmail
  });

  // 1. Tài khoản Admin vận hành trường (KHÔNG tạo hồ sơ Employee / Chấm công / Bảng lương)
  const list = [
    mk(
      'admin',
      uName('admin', 'admin_hanghainam', `admin_${sfx}`),
      'admin',
      'office_admin',
      '',
      'HR_ADMINISTRATION',
      isHH ? 'Đồng Văn Rồng' : bare ? 'Nguyễn Minh Quản' : genPersonName(schoolIdx * 31 + 1, 'male'),
      'male',
      0,
      0,
      'all',
      isHH ? 'vao@gmail.com' : ''
    )
  ];

  for (let cIdx = 1; cIdx < campuses.length; cIdx += 1) {
    list.push(
      mk(
        `admin_cs${cIdx + 1}`,
        bare && cIdx === 1 ? 'admin_cs2' : `admin_cs${cIdx + 1}_${tag}`,
        'admin',
        'office_admin',
        '',
        'HR_ADMINISTRATION',
        `${genPersonName(schoolIdx * 37 + cIdx, 'male')} (Admin ${campuses[cIdx].code})`,
        'male',
        0,
        cIdx,
        'campus'
      )
    );
  }

  // 2. Nhân sự hưởng lương (BGH, Tổng phụ trách, HR, Kế toán, Bếp, Bảo vệ)
  list.push(
    mk('principal', uName('principal', 'principal_hh', `principal_${sfx}`), 'principal', 'principal', 'principal', 'BOARD_OF_DIRECTORS', isHH ? 'ThS. Nguyễn Thu Minh' : bare ? 'ThS. Trương Đình Hoàng' : `ThS. ${genPersonName(schoolIdx * 41 + 2, 'female')}`, bare ? 'male' : 'female', 22000000),
    mk('supervisor', uName('tongphutrach', 'tpt_hh', `tpt_${tag}`), 'teacher', 'youth_leader', 'teacher', 'BOARD_OF_DIRECTORS', bare ? 'Cô Đặng Thu Trang' : `Cô ${genPersonName(schoolIdx * 43 + 3, 'female')}`, 'female', 13800000),
    mk('hr', uName('hr', 'dophuongthao', `hr_${sfx}`), 'hr', 'hr', 'hr', 'HR_ADMINISTRATION', isHH ? 'Đỗ Phương Thảo' : bare ? 'Lê Hoàng Yến' : genPersonName(schoolIdx * 47 + 4, 'female'), 'female', 12800000, 0, undefined, isHH ? 'dovankhoa091@gmail.com' : ''),
    mk('accountant', uName('accountant', 'ketoan_hh', `ketoan_${sfx}`), 'accountant', 'chief_accountant', 'accountant', 'FINANCE_ACCOUNTING', isHH ? 'Phạm Hải Yến' : bare ? 'Phạm Quốc Tuấn' : genPersonName(schoolIdx * 53 + 5, 'female'), bare ? 'male' : 'female', 14500000),
    mk('chef', uName('chef', 'bep_hh', `chef_${sfx}`), 'chef', 'head_chef', 'chef', 'BOARDING_KITCHEN', bare ? 'Đặng Văn Hùng' : genPersonName(schoolIdx * 59 + 6, 'male'), 'male', 11800000),
    mk('subChef', uName('phubep', 'phubep_hh', `phubep_${tag}`), 'chef', 'chef', 'chef', 'BOARDING_KITCHEN', bare ? 'Trần Thị Hoa' : genPersonName(schoolIdx * 61 + 7, 'female'), 'female', 8800000),
    mk('guard', uName('guard', 'baove_hh', `guard_${sfx}`), 'guard', 'security', 'guard', 'SECURITY_OPERATIONS', bare ? 'Hoàng Văn Bình' : genPersonName(schoolIdx * 67 + 8, 'male'), 'male', 8500000)
  );

  if (campuses.length > 1) {
    list.push(
      mk('vicePrincipalCs2', bare ? 'phohieutruong' : `phoht_cs2_${tag}`, 'principal', 'vice_principal', 'principal', 'BOARD_OF_DIRECTORS', bare ? 'ThS. Nguyễn Thu Hà (Phó HT CS2)' : `ThS. ${genPersonName(schoolIdx * 71 + 9, 'female')}`, 'female', 17500000, 1, 'campus'),
      mk('chefCs2', bare ? 'bep_cs2' : `bep_cs2_${tag}`, 'chef', 'head_chef', 'chef', 'BOARDING_KITCHEN', bare ? 'Lê Văn Tùng (Bếp trưởng CS2)' : genPersonName(schoolIdx * 73 + 10, 'male'), 'male', 11400000, 1, 'campus')
    );
  }

  // 3. Đội ngũ Giáo viên chủ nhiệm & Giáo viên phụ / Bảo mẫu
  for (let c = 0; c < spec.classCount; c += 1) {
    const cpIdx = c % campuses.length;
    const deptCode = c % AGE_TEMPLATES.length <= 1 ? 'NURSERY_BLOCK' : 'KINDERGARTEN_BLOCK';
    const scope = cpIdx > 0 ? 'campus' : undefined;
    list.push(
      mk(`homeroom_${c}`, bare && c === 0 ? 'teacher' : `gv_${tag}_${pad2(c + 1)}`, 'teacher', 'teacher', 'teacher', deptCode, bare && c === 0 ? 'Cô Nguyễn Thị Mai' : `Cô ${genPersonName(schoolIdx * 101 + c * 3 + 11, 'female')}`, 'female', 10200000 + (c % 4) * 400000, cpIdx, scope),
      mk(`assistant_${c}`, bare && c === 0 ? 'giaovienphu' : `gvp_${tag}_${pad2(c + 1)}`, 'teacher', 'assistant_teacher', 'teacher', deptCode, bare && c === 0 ? 'Cô Đỗ Thị Lan (Bảo mẫu)' : `Cô ${genPersonName(schoolIdx * 131 + c * 5 + 17, 'female')}`, 'female', 8600000 + (c % 3) * 300000, cpIdx, scope)
    );
  }
  return list;
}

async function seedTenantAndStaff({ spec, schoolIdx, passwordHash, plainPassword, permMap, activeMonths, preservedAccounts = new Map() }) {
  const now = new Date();
  const schoolCreatedAt = startOfWorkDate(activeMonths[0].firstDayYmd);
  const campuses = (spec.campuses || [{ code: 'CS-CHINH', name: 'Cơ sở chính', address: spec.address }]).map((cp) => ({
    code: cp.code,
    name: cp.name,
    address: cp.address || spec.address,
    phone: spec.phone || `024388${pad2(schoolIdx + 10)}88`,
    managerName: cp.managerName || spec.representativeName || 'Ban Giám hiệu',
    openTime: '07:00',
    closeTime: '17:30',
    maxClassrooms: 25,
    isActive: true
  }));

  const tenant = await Tenant.create({
    code: spec.code,
    name: spec.name,
    organizationCode: spec.code.split('-')[0],
    status: 'active',
    subscriptionPlan: spec.plan,
    enabledModules: [...spec.enabledModules],
    config: { moduleGateConfigured: true },
    contactEmail: spec.code === 'HANGHAI-NAM' ? 'vao@gmail.com' : `vanphong@${spec.suffix}.edu.vn`,
    contactPhone: spec.phone || `0904${pad2(schoolIdx + 11)}6868`,
    address: spec.address,
    representativeName: spec.representativeName || `ThS. ${genPersonName(schoolIdx * 19 + 5, 'female')}`,
    licenseExpiresAt: new Date(now.getTime() + 365 * 86400000),
    campuses,
    quotas: { maxCampuses: Math.max(4, campuses.length + 1), maxStudents: 1200, maxStaff: 250 },
    saasBilling: { discountPercent: spec.plan === 'enterprise' ? 10 : 0, billingNote: `Hợp đồng 2 năm - ${spec.name}` },
    createdAt: schoolCreatedAt,
    updatedAt: now
  });

  const encryptedPassword = encryptHandoverPassword(tenant._id, plainPassword);
  const depts = await Department.insertMany([
    { tenantId: tenant._id, code: 'BOARD_OF_DIRECTORS', name: 'Ban Giám hiệu & Chuyên môn', status: 'active' },
    { tenantId: tenant._id, code: 'NURSERY_BLOCK', name: 'Tổ Nhà trẻ (6 – 36 tháng)', status: 'active' },
    { tenantId: tenant._id, code: 'KINDERGARTEN_BLOCK', name: 'Tổ Mẫu giáo (3 – 6 tuổi)', status: 'active' },
    { tenantId: tenant._id, code: 'BOARDING_KITCHEN', name: 'Tổ Bếp ăn Bán trú & Dinh dưỡng', status: 'active' },
    { tenantId: tenant._id, code: 'ADMIN_FINANCE_SECURITY', name: 'Tổ Hành chính – Kế toán – An ninh', status: 'active' }
  ]);
  const deptMap = {
    BOARD_OF_DIRECTORS: depts[0]._id,
    NURSERY_BLOCK: depts[1]._id,
    KINDERGARTEN_BLOCK: depts[2]._id,
    BOARDING_KITCHEN: depts[3]._id,
    HR_ADMINISTRATION: depts[4]._id,
    FINANCE_ACCOUNTING: depts[4]._id,
    SECURITY_OPERATIONS: depts[4]._id
  };

  const staffDefs = buildStaffDefinitions(spec, campuses, schoolIdx);
  const staffUserDocs = [];
  const employeeDocs = [];
  const usersByKey = {};
  const employeesByKey = {};
  let empSeq = 1;

  for (let i = 0; i < staffDefs.length; i += 1) {
    const s = staffDefs[i];
    const cp = campuses[s.campusIdx || 0];
    const uid = new mongoose.Types.ObjectId();
    const isOpAdmin = s.role === 'admin';
    const empCode = isOpAdmin ? '' : String(empSeq++);
    const permIds = (ROLE_PERMISSION_NAMES[s.role] || []).map((n) => permMap[n]).filter(Boolean);

    const preserved = preservedAccounts.get(`${spec.code}:${s.username.toLowerCase()}`) || null;
    const resolvedEmail = (preserved?.email || s.customEmail || `${s.username}@${spec.suffix}.edu.vn`).toLowerCase();
    const resolvedPhone = preserved?.phone || `091${pad2(schoolIdx + 1)}${String(10000 + i).slice(-5)}`;
    const resolvedPassHash = preserved?.passwordHash || passwordHash;

    const uDoc = {
      _id: uid,
      tenantId: tenant._id,
      username: s.username,
      passwordHash: resolvedPassHash,
      role: s.role,
      permissions: permIds,
      campusScope: s.campusScope || (s.campusIdx === 0 ? 'all' : ''),
      profile: {
        fullName: preserved?.fullName || s.fullName,
        gender: s.gender,
        phone: resolvedPhone,
        email: resolvedEmail,
        address: cp.address,
        ethnicity: 'Kinh'
      },
      ...(isOpAdmin ? {} : {
        employeeInfo: {
          employeeId: empCode, baseSalary: s.salary, position: s.pos,
          departmentCode: s.deptCode, campus: cp.name, campusCode: cp.code, hireDate: schoolCreatedAt
        }
      }),
      status: 'active',
      handoverSlip: { issuedAt: schoolCreatedAt, issuedByName: 'Ban Quản trị Nhà trường', issueType: 'new_account', encryptedPassword, passwordChangedByUser: false },
      createdAt: schoolCreatedAt,
      updatedAt: now
    };
    staffUserDocs.push(uDoc);
    usersByKey[s.key] = uDoc;

    if (!isOpAdmin) {
      const eDoc = {
        _id: new mongoose.Types.ObjectId(),
        tenantId: tenant._id,
        userId: uid,
        employeeCode: empCode,
        fullName: s.fullName,
        gender: s.gender,
        birthDate: new Date(Date.UTC(1986 + (i % 12), i % 12, 10 + (i % 15))),
        phone: uDoc.profile.phone,
        email: uDoc.profile.email,
        address: cp.address,
        ethnicity: 'Kinh',
        idCard: `00108${pad2(schoolIdx)}${String(10000 + i).slice(-5)}`,
        idCardIssueDate: new Date('2022-05-15'),
        idCardIssuePlace: 'CUC_CS_QLHC_TTXH',
        departmentId: deptMap[s.deptCode],
        departmentCode: s.deptCode,
        position: s.pos,
        payrollRole: s.payrollRole,
        campus: cp.name,
        campusCode: cp.code,
        contractType: 'indefinite',
        contractNumber: `HD-${spec.shortTag.toUpperCase()}-${pad2(empSeq)}`,
        contractSignedDate: schoolCreatedAt,
        contractStartDate: schoolCreatedAt,
        salaryConfig: {
          baseSalary: s.salary,
          positionAllowance: s.role === 'principal' ? 2000000 : 750000,
          lunchAllowance: 730000,
          standardWorkDays: 26,
          lowMonthlySalaryConfirmed: true,
          bankAccount: {
            bankName: BANK_CODES[i % BANK_CODES.length],
            accountNumber: `1903${pad2(schoolIdx + 10)}88${pad2(i + 1)}`,
            accountHolder: toAsciiHolder(s.fullName)
          }
        },
        startDate: schoolCreatedAt,
        status: 'active'
      };
      employeeDocs.push(eDoc);
      employeesByKey[s.key] = eDoc;
    }
  }

  await bulkInsertChunks(User, staffUserDocs);
  await bulkInsertChunks(Employee, employeeDocs);

  if (campuses.length > 1 && usersByKey.admin_cs2) {
    await Tenant.updateOne(
      { _id: tenant._id, 'campuses.code': campuses[1].code },
      {
        $set: {
          'campuses.$.campusAdminUserId': usersByKey.admin_cs2._id,
          ...(usersByKey.vicePrincipalCs2 ? { 'campuses.$.vicePrincipalUserId': usersByKey.vicePrincipalCs2._id } : {})
        }
      }
    );
  }

  return { tenant, campuses, schoolCreatedAt, encryptedPassword, usersByKey, employeesByKey, staffUserDocs, employeeDocs, nextEmpSeq: empSeq };
}

module.exports = { seedTenantAndStaff };
