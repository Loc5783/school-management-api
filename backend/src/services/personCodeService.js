'use strict';

/**
 * @fileoverview Dịch vụ cấp phát và kiểm tra tính duy nhất tuyệt đối của Mã ID cá nhân trên toàn trường (`tenantId`),
 * tương thích chuẩn số nguyên 32-bit (`Int32 <= 2.147.483.647`) với máy chấm công Hikvision ISAPI, ZKTeco, Ronald Jack, Wise Eye...
 *
 * Quy chuẩn đặt Mã ID:
 * 1. Học sinh (`generateNextStudentCodeBySchoolYear`):
 *    - Định dạng số nguyên dương 8 chữ số: `YY1YY2SSSS` (ví dụ niên khóa `2026-2027` -> `26270001`, `26270002`...).
 *      + `YY1YY2` (4 chữ số đầu): Niên khóa từ năm nào đến năm nào (`2627` = `2026-2027`).
 *      + `SSSS` (4 chữ số tiếp theo): Số thứ tự định danh duy nhất của học sinh trong niên khóa tại trường (`0001`..`9999`, tự mở rộng 5 số nếu > 9.999).
 *    - Giá trị số nguyên ~ `26.270.001` << `2.147.483.647` (`Int32`), không có chữ cái, không có số `0` ở đầu -> nạp thẳng vào mọi dòng máy chấm công và không bị Excel cắt số đầu.
 * 2. Nhân sự (`generateNextPersonCode`):
 *    - Dãy số nguyên dương nhỏ (`1, 2, 3...` dưới `10.000.000`), tách biệt hoàn toàn với dải 8 chữ số niên khóa của học sinh.
 * 3. Kiểm tra chống trùng chéo (`assertPersonCodeAvailable`):
 *    - Đối chiếu trên cả 3 bảng `Student` (gồm cả học sinh đang học và đã nghỉ/tốt nghiệp), `Employee`, `User` trong cùng `tenantId`.
 */

const mongoose = require('mongoose');
const StudentCodeCounter = require('../models/zone3_school/StudentCodeCounter');

// Bucket year = 0 dành cho dãy số nhân sự (1, 2, 3...); Học sinh dùng bucket theo niên khóa (VD: year = 2627)
const UNIFIED_PERSON_SEQUENCE_BUCKET = 0;
const MAX_DEVICE_INT32_ID = 2147483647;
const STAFF_NUMERIC_CEILING = 10000000;
const VALID_PERSON_CODE_REGEX = /^[A-Z0-9_-]{1,30}$/;

/**
 * Tạo đối tượng lỗi kèm mã HTTP chuẩn.
 *
 * @param {string} message
 * @param {number} statusCode
 * @returns {Error}
 */
const createCodeError = (message, statusCode = 422) => Object.assign(new Error(message), { statusCode });

/**
 * Suy ra chuỗi niên khóa `YYYY-YYYY` từ ngày nhập học hoặc thời điểm hiện tại.
 *
 * @param {Date | string} [dateInput=new Date()]
 * @returns {string}
 */
const deriveAcademicSchoolYear = (dateInput = new Date()) => {
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const startYear = safeDate.getMonth() >= 7 ? safeDate.getFullYear() : safeDate.getFullYear() - 1;
  return `${startYear}-${startYear + 1}`;
};

/**
 * Xác định niên khóa hiệu lực khi cấp Mã ID học sinh:
 * - Ưu tiên niên khóa truyền tường minh (`explicitSchoolYear`) hoặc suy từ `admissionDate`.
 * - Nếu chỉ có `classroomSchoolYear` (có thể mang mặc định cũ `'2025-2026'`), lấy niên khóa lớn hơn giữa lớp và thời điểm hiện tại.
 */
const resolveEffectiveStudentSchoolYear = ({
  explicitSchoolYear = '',
  admissionDate = null,
  classroomSchoolYear = '',
  now = new Date()
} = {}) => {
  if (explicitSchoolYear && /^\d{4}\s*[-–/]\s*\d{4}$/.test(String(explicitSchoolYear).trim())) {
    return String(explicitSchoolYear).trim();
  }
  if (admissionDate) {
    const parsedAdm = admissionDate instanceof Date ? admissionDate : new Date(admissionDate);
    if (!Number.isNaN(parsedAdm.getTime())) {
      return deriveAcademicSchoolYear(parsedAdm);
    }
  }
  const currentSY = deriveAcademicSchoolYear(now);
  const clsMatch = String(classroomSchoolYear || '').trim().match(/^(\d{4})\s*[-–/]\s*(\d{4})$/);
  if (!clsMatch) return currentSY;
  const clsStart = Number(clsMatch[1]);
  const curStart = Number(currentSY.split('-')[0]);
  return clsStart >= curStart ? `${clsStart}-${clsStart + 1}` : currentSY;
};

/**
 * Trích xuất 4 chữ số đầu `YY1YY2` đại diện niên khóa (ví dụ `"2026-2027"` -> `"2627"`).
 * Đảm bảo chữ số đầu tiên luôn từ `1..9` để giữ nguyên giá trị kiểu `Int32` trên máy chấm công & Excel.
 *
 * @param {string} [schoolYearInput='']
 * @param {Date | string} [fallbackDate=new Date()]
 * @returns {string} Chuỗi 4 chữ số đầu của mã học sinh (VD: `"2627"`)
 */
const resolveSchoolYearPrefix = (schoolYearInput = '', fallbackDate = new Date()) => {
  const raw = String(schoolYearInput || '').trim();
  const match = raw.match(/^(\d{4})\s*[-–/]\s*(\d{4})$/);
  let startYear;
  let endYear;

  if (match) {
    startYear = Number(match[1]);
    endYear = Number(match[2]);
  } else {
    const derived = deriveAcademicSchoolYear(fallbackDate);
    const parts = derived.split('-');
    startYear = Number(parts[0]);
    endYear = Number(parts[1]);
  }

  const yy1 = String(startYear % 100).padStart(2, '0');
  const yy2 = String(endYear % 100).padStart(2, '0');
  const candidatePrefix = `${yy1}${yy2}`;

  // Bảo vệ trường hợp năm 2000-2009 có chữ số đầu bằng '0' -> dùng 4 số năm đầy đủ để không mất số 0 đầu khi ép Int
  if (candidatePrefix.startsWith('0')) {
    return String(startYear);
  }
  return candidatePrefix;
};

/**
 * Ghép tiền tố niên khóa `YY1YY2` và số thứ tự thành Mã ID số nguyên dương (VD: `"2627"` + `1` -> `"26270001"`).
 *
 * @param {string} prefix Chuỗi 4 chữ số niên khóa (VD: `"2627"`)
 * @param {number} sequence Số thứ tự dương (`>= 1`)
 * @returns {string}
 */
const formatSchoolYearStudentCode = (prefix, sequence) => {
  const safeSeq = Math.max(1, Math.trunc(Number(sequence) || 1));
  const code = `${prefix}${String(safeSeq).padStart(4, '0')}`;
  const numericVal = Number.parseInt(code, 10);
  if (!Number.isSafeInteger(numericVal) || numericVal > MAX_DEVICE_INT32_ID) {
    throw createCodeError(
      `Bộ đếm mã học sinh niên khóa ${prefix} đã vượt giới hạn phần cứng máy chấm công (${MAX_DEVICE_INT32_ID}).`,
      422
    );
  }
  return code;
};

/**
 * Chuẩn hóa và kiểm tra định dạng Mã ID cá nhân / máy chấm công:
 * - Nếu là chuỗi thuần chữ số: bắt buộc là số nguyên dương `1 .. 2.147.483.647` (`Int32` tương thích Hikvision, ZKTeco, Ronald Jack...).
 *   Nếu người dùng dán nhầm Mã định danh công dân / Bộ GD&ĐT 11–12 chữ số vào cột Mã ID, báo lỗi hướng dẫn chuyển cột rõ ràng.
 * - Vẫn hỗ trợ mã chữ-số không dấu tối đa 30 ký tự để tương thích ngược với dữ liệu lịch sử của trường.
 *
 * @param {string | number} rawCode
 * @returns {string}
 */
const normalizePersonCode = (rawCode) => {
  const trimmed = String(rawCode ?? '').trim().toUpperCase();
  if (!trimmed) return '';

  if (/^\d+$/.test(trimmed)) {
    if (trimmed.length >= 11) {
      throw createCodeError(
        `Mã ID "${trimmed}" có ${trimmed.length} chữ số, vượt giới hạn số nguyên của máy chấm công (chuẩn 8 số dạng 26270001). Nếu đây là Mã định danh cá nhân/Bộ GD&ĐT, vui lòng điền sang cột "Mã định danh học sinh".`,
        422
      );
    }
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw createCodeError('Mã ID phải là số nguyên dương lớn hơn 0 (ví dụ: 26270001)', 422);
    }
    if (num > MAX_DEVICE_INT32_ID) {
      throw createCodeError(
        `Mã ID số "${trimmed}" vượt giới hạn phần cứng 32-bit của máy chấm công (tối đa ${MAX_DEVICE_INT32_ID.toLocaleString('vi-VN')}, khuyến nghị chuẩn 8 số như 26270001).`,
        422
      );
    }
    return String(num);
  }

  if (!VALID_PERSON_CODE_REGEX.test(trimmed)) {
    throw createCodeError('Mã ID chỉ được chứa chữ số hoặc chữ cái không dấu (khuyến nghị số nguyên 8 chữ số dạng 26270001)', 422);
  }

  return trimmed;
};

/**
 * Xây dựng bộ lọc `tenantId` chuẩn SaaS Multi-Tenant.
 *
 * @param {import('mongoose').Types.ObjectId | string | null} tenantId
 * @returns {Record<string, any>}
 */
const buildScopeFilter = (tenantId) => (tenantId ? { tenantId } : { tenantId: { $in: [null, undefined] } });

/**
 * Kiểm tra Mã ID chưa bị bất kỳ Học sinh (cả đang học lẫn đã nghỉ), Nhân viên hay Tài khoản nào trong trường sử dụng.
 *
 * @param {object} params
 * @param {string | number} params.code
 * @param {import('mongoose').Types.ObjectId | string | null} [params.tenantId=null]
 * @param {import('mongoose').Types.ObjectId | string | null} [params.excludeEmployeeId=null]
 * @param {import('mongoose').Types.ObjectId | string | null} [params.excludeUserId=null]
 * @param {import('mongoose').Types.ObjectId | string | null} [params.excludeStudentId=null]
 * @param {import('mongoose').ClientSession | null} [params.session=null]
 * @returns {Promise<string>} Mã đã chuẩn hóa nếu hợp lệ và chưa bị trùng
 */
const getModels = () => ({
  Employee: mongoose.models.Employee || require('../models/zone2_hr/Employee'),
  User: mongoose.models.User || require('../models/zone1_system/User'),
  Student: mongoose.models.Student || require('../models/zone3_school/Student')
});

const assertPersonCodeAvailable = async ({
  code,
  tenantId = null,
  excludeEmployeeId = null,
  excludeUserId = null,
  excludeStudentId = null,
  session = null
}) => {
  const cleanCode = normalizePersonCode(code);
  if (!cleanCode) {
    throw createCodeError('Vui lòng nhập Mã ID hợp lệ', 422);
  }

  const { Employee, User, Student } = getModels();
  const scope = buildScopeFilter(tenantId);

  const empFilter = { ...scope, employeeCode: cleanCode };
  if (excludeEmployeeId) empFilter._id = { $ne: excludeEmployeeId };

  const userFilter = { ...scope, 'employeeInfo.employeeId': cleanCode };
  if (excludeUserId) userFilter._id = { $ne: excludeUserId };

  const stuFilter = { ...scope, studentCode: cleanCode };
  if (excludeStudentId) stuFilter._id = { $ne: excludeStudentId };

  // NOTE: Không chạy Promise.all trên cùng một ClientSession đang mở Transaction của Replica Set
  let conflictEmp;
  let conflictUser;
  let conflictStu;
  if (session) {
    conflictEmp = await Employee.findOne(empFilter).select('fullName').session(session).lean();
    if (!conflictEmp) {
      conflictUser = await User.findOne(userFilter).select('username profile.fullName').session(session).lean();
    }
    if (!conflictEmp && !conflictUser) {
      conflictStu = await Student.findOne(stuFilter).select('fullName className').session(session).lean();
    }
  } else {
    [conflictEmp, conflictUser, conflictStu] = await Promise.all([
      Employee.findOne(empFilter).select('fullName').lean(),
      User.findOne(userFilter).select('username profile.fullName').lean(),
      Student.findOne(stuFilter).select('fullName className').lean()
    ]);
  }

  if (conflictEmp) {
    throw createCodeError(
      `Mã ID "${cleanCode}" đã được cấp cho nhân sự "${conflictEmp.fullName}". Nhân viên và học sinh dùng chung bộ nhớ ID trên máy chấm công nên không được trùng nhau.`,
      409
    );
  }
  if (conflictUser) {
    const name = conflictUser.profile?.fullName || conflictUser.username;
    throw createCodeError(
      `Mã ID "${cleanCode}" đã được gắn với tài khoản nhân sự "${name}". Vui lòng chọn mã khác hoặc để trống để tự sinh.`,
      409
    );
  }
  if (conflictStu) {
    const clsNote = conflictStu.className ? ` (Lớp ${conflictStu.className})` : '';
    throw createCodeError(
      `Mã ID "${cleanCode}" đã được cấp cho học sinh "${conflictStu.fullName}"${clsNote}. Vui lòng để trống ô Mã ID để hệ thống tự cấp mã nối tiếp không trùng.`,
      409
    );
  }

  return cleanCode;
};

/**
 * Tìm số nguyên dương lớn nhất trong dải mã nhân sự (`< 10.000.000`) của trường.
 */
const findCurrentMaxStaffNumericCode = async (tenantId, session = null) => {
  const { Employee, User, Student } = getModels();
  const scope = buildScopeFilter(tenantId);

  let emps;
  let users;
  let students;
  if (session) {
    emps = await Employee.find({ ...scope, employeeCode: /^\d{1,7}$/ }).select('employeeCode').session(session).lean();
    users = await User.find({ ...scope, 'employeeInfo.employeeId': /^\d{1,7}$/ }).select('employeeInfo.employeeId').session(session).lean();
    students = await Student.find({ ...scope, studentCode: /^\d{1,7}$/ }).select('studentCode').session(session).lean();
  } else {
    [emps, users, students] = await Promise.all([
      Employee.find({ ...scope, employeeCode: /^\d{1,7}$/ }).select('employeeCode').lean(),
      User.find({ ...scope, 'employeeInfo.employeeId': /^\d{1,7}$/ }).select('employeeInfo.employeeId').lean(),
      Student.find({ ...scope, studentCode: /^\d{1,7}$/ }).select('studentCode').lean()
    ]);
  }

  let maxVal = 0;
  for (const item of emps) {
    const n = Number.parseInt(item.employeeCode, 10);
    if (Number.isSafeInteger(n) && n > 0 && n < STAFF_NUMERIC_CEILING && n > maxVal) maxVal = n;
  }
  for (const item of users) {
    const n = Number.parseInt(item.employeeInfo?.employeeId, 10);
    if (Number.isSafeInteger(n) && n > 0 && n < STAFF_NUMERIC_CEILING && n > maxVal) maxVal = n;
  }
  for (const item of students) {
    const n = Number.parseInt(item.studentCode, 10);
    if (Number.isSafeInteger(n) && n > 0 && n < STAFF_NUMERIC_CEILING && n > maxVal) maxVal = n;
  }
  return maxVal;
};

/**
 * Tìm số thứ tự đuôi lớn nhất (`SSSS`) đã được cấp trong cùng tiền tố niên khóa `YY1YY2` (VD: `"2627"` -> quét `"26270001"`..`"262799999"`).
 * Quét trên cả `Student` (mọi trạng thái), `Employee`, `User` để không bao giờ cấp trùng với mã nhập tay trước đó.
 *
 * @param {import('mongoose').Types.ObjectId | string | null} tenantId
 * @param {string} prefix Chuỗi 4 chữ số niên khóa (VD: `"2627"`)
 * @param {import('mongoose').ClientSession | null} [session=null]
 * @returns {Promise<number>}
 */
const findMaxSequenceForSchoolYearPrefix = async (tenantId, prefix, session = null) => {
  const { Employee, User, Student } = getModels();
  const scope = buildScopeFilter(tenantId);
  const prefixRegex = new RegExp(`^${prefix}\\d{4,5}$`);

  let students;
  let emps;
  let users;
  if (session) {
    students = await Student.find({ ...scope, studentCode: prefixRegex }).select('studentCode').session(session).lean();
    emps = await Employee.find({ ...scope, employeeCode: prefixRegex }).select('employeeCode').session(session).lean();
    users = await User.find({ ...scope, 'employeeInfo.employeeId': prefixRegex }).select('employeeInfo.employeeId').session(session).lean();
  } else {
    [students, emps, users] = await Promise.all([
      Student.find({ ...scope, studentCode: prefixRegex }).select('studentCode').lean(),
      Employee.find({ ...scope, employeeCode: prefixRegex }).select('employeeCode').lean(),
      User.find({ ...scope, 'employeeInfo.employeeId': prefixRegex }).select('employeeInfo.employeeId').lean()
    ]);
  }

  let maxSeq = 0;
  const inspectCode = (codeStr) => {
    const str = String(codeStr || '').trim();
    if (!str.startsWith(prefix)) return;
    const totalNum = Number.parseInt(str, 10);
    if (!Number.isSafeInteger(totalNum) || totalNum > MAX_DEVICE_INT32_ID) return;
    const suffixNum = Number.parseInt(str.slice(prefix.length), 10);
    if (Number.isSafeInteger(suffixNum) && suffixNum > maxSeq) {
      maxSeq = suffixNum;
    }
  };

  students.forEach((s) => inspectCode(s.studentCode));
  emps.forEach((e) => inspectCode(e.employeeCode));
  users.forEach((u) => inspectCode(u.employeeInfo?.employeeId));

  return maxSeq;
};

/**
 * Sinh tự động Mã số Nhân sự tiếp theo (`"1"`, `"2"`, `"3"`...) trong phạm vi trường.
 */
const generateNextPersonCode = async ({ tenantId = null, session = null } = {}) => {
  const counterFilter = {
    tenantId: tenantId || null,
    year: UNIFIED_PERSON_SEQUENCE_BUCKET
  };

  let counter = await StudentCodeCounter.findOneAndUpdate(
    counterFilter,
    {
      $inc: { sequence: 1 },
      $setOnInsert: { tenantId: tenantId || null, year: UNIFIED_PERSON_SEQUENCE_BUCKET }
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session }
  );

  let candidate = String(counter.sequence);

  try {
    await assertPersonCodeAvailable({ code: candidate, tenantId, session });
    return candidate;
  } catch (err) {
    if (err.statusCode !== 409) throw err;

    const currentMax = await findCurrentMaxStaffNumericCode(tenantId, session);
    const nextSafe = Math.max(counter.sequence, currentMax) + 1;
    counter = await StudentCodeCounter.findOneAndUpdate(
      counterFilter,
      { $max: { sequence: nextSafe } },
      { upsert: true, returnDocument: 'after', session }
    );
    return String(counter.sequence);
  }
};

/**
 * Sinh tự động Mã ID Học sinh chuẩn số nguyên `YY1YY2SSSS` (VD: `"26270001"`) theo Niên khóa & Cơ sở trường.
 * Đảm bảo nguyên tử (atomic), không bao giờ trùng với học sinh cũ (kể cả mã nhập tay nhảy cóc) hoặc nhân sự,
 * và tương thích 100% với máy chấm công Hikvision / ZKTeco / Ronald Jack (`Int32`).
 *
 * @param {object} [params]
 * @param {import('mongoose').Types.ObjectId | string | null} [params.tenantId=null]
 * @param {string} [params.schoolYear=''] Chuỗi niên khóa dạng `"2026-2027"`
 * @param {Date | string} [params.date=new Date()] Ngày nhập học dự phòng nếu chưa truyền `schoolYear`
 * @param {import('mongoose').ClientSession | null} [params.session=null]
 * @returns {Promise<string>} Mã ID học sinh 8 chữ số (VD: `"26270001"`)
 */
const generateNextStudentCodeBySchoolYear = async ({
  tenantId = null,
  schoolYear = '',
  date = new Date(),
  session = null
} = {}) => {
  const prefix = resolveSchoolYearPrefix(schoolYear, date);
  const bucketYear = Number.parseInt(prefix, 10);
  const counterFilter = {
    tenantId: tenantId || null,
    year: bucketYear
  };

  let counter = await StudentCodeCounter.findOneAndUpdate(
    counterFilter,
    {
      $inc: { sequence: 1 },
      $setOnInsert: { tenantId: tenantId || null, year: bucketYear }
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session }
  );

  // Kiểm tra nếu trường đã từng có học sinh nhập mã tay lớn hơn bộ đếm (VD: nhập tay 26270010 khi bộ đếm đang ở 1)
  // thì đồng bộ bộ đếm nhảy vượt qua max hiện có để các học sinh sau nối tiếp liên tục (26270011, 26270012...)
  const existingMaxSeq = await findMaxSequenceForSchoolYearPrefix(tenantId, prefix, session);
  if (existingMaxSeq >= counter.sequence) {
    const syncedSeq = existingMaxSeq + 1;
    counter = await StudentCodeCounter.findOneAndUpdate(
      counterFilter,
      { $max: { sequence: syncedSeq } },
      { upsert: true, returnDocument: 'after', session }
    );
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = formatSchoolYearStudentCode(prefix, counter.sequence);
    try {
      await assertPersonCodeAvailable({ code: candidate, tenantId, session });
      return candidate;
    } catch (err) {
      if (err.statusCode !== 409) throw err;
      counter = await StudentCodeCounter.findOneAndUpdate(
        counterFilter,
        { $inc: { sequence: 1 } },
        { upsert: true, returnDocument: 'after', session }
      );
    }
  }

  throw createCodeError('Không thể cấp phát mã ID học sinh duy nhất do xung đột dữ liệu đồng thời. Vui lòng thử lại.', 409);
};

/**
 * Dự tính trước danh sách Mã ID chuẩn `YY1YY2SSSS` sẽ cấp cho các dòng để trống Mã ID khi Xem trước Excel (Preview),
 * đảm bảo né toàn bộ mã đã có trong DB và toàn bộ mã nhập tay trong cùng file Excel mà chưa ghi vào DB.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId | string | null} [params.tenantId=null]
 * @param {Array<{ schoolYear?: string, admissionDate?: string | Date, manualCode?: string }>} params.items
 * @returns {Promise<string[]>} Mảng mã dự kiến tương ứng theo thứ tự `items`
 */
const previewSequentialStudentCodes = async ({ tenantId = null, items = [] } = {}) => {
  if (!items.length) return [];

  const scope = buildScopeFilter(tenantId);
  const { Employee, User, Student } = getModels();

  // Thu thập tất cả các prefix niên khóa xuất hiện trong lô import
  const prefixes = [
    ...new Set(items.map((it) => resolveSchoolYearPrefix(it.schoolYear, it.admissionDate || new Date())))
  ];
  const bucketYears = prefixes.map((p) => Number.parseInt(p, 10));
  const combinedRegex = new RegExp(`^(${prefixes.join('|')})\\d{4,5}$`);

  const [counters, existingStudents, existingEmps, existingUsers] = await Promise.all([
    StudentCodeCounter.find({ tenantId: tenantId || null, year: { $in: bucketYears } }).lean(),
    Student.find({ ...scope, studentCode: combinedRegex }).select('studentCode').lean(),
    Employee.find({ ...scope, employeeCode: combinedRegex }).select('employeeCode').lean(),
    User.find({ ...scope, 'employeeInfo.employeeId': combinedRegex }).select('employeeInfo.employeeId').lean()
  ]);

  const usedSet = new Set();
  const maxSeqByPrefix = new Map(prefixes.map((p) => [p, 0]));

  for (const c of counters) {
    const p = String(c.year);
    if (maxSeqByPrefix.has(p) && c.sequence > maxSeqByPrefix.get(p)) {
      maxSeqByPrefix.set(p, c.sequence);
    }
  }

  const registerUsedCode = (raw) => {
    const str = String(raw || '').trim().toUpperCase();
    if (!str) return;
    usedSet.add(str);
    for (const p of prefixes) {
      if (str.startsWith(p) && /^\d+$/.test(str)) {
        const suffix = Number.parseInt(str.slice(p.length), 10);
        if (Number.isSafeInteger(suffix) && suffix > (maxSeqByPrefix.get(p) || 0)) {
          maxSeqByPrefix.set(p, suffix);
        }
      }
    }
  };

  existingStudents.forEach((s) => registerUsedCode(s.studentCode));
  existingEmps.forEach((e) => registerUsedCode(e.employeeCode));
  existingUsers.forEach((u) => registerUsedCode(u.employeeInfo?.employeeId));
  items.forEach((it) => {
    if (it.manualCode) registerUsedCode(it.manualCode);
  });

  const nextCursorByPrefix = new Map();
  for (const [p, maxSeq] of maxSeqByPrefix.entries()) {
    nextCursorByPrefix.set(p, maxSeq + 1);
  }

  return items.map((it) => {
    if (it.manualCode) return String(it.manualCode).trim().toUpperCase();
    const p = resolveSchoolYearPrefix(it.schoolYear, it.admissionDate || new Date());
    let seq = nextCursorByPrefix.get(p) || 1;
    let candidate = formatSchoolYearStudentCode(p, seq);
    while (usedSet.has(candidate)) {
      seq += 1;
      candidate = formatSchoolYearStudentCode(p, seq);
    }
    usedSet.add(candidate);
    nextCursorByPrefix.set(p, seq + 1);
    return candidate;
  });
};

/**
 * Tạo danh sách các biến thể mã nhân sự / học sinh để đối chiếu linh hoạt với sự kiện máy chấm công
 * (ví dụ `"005"` <-> `"5"`, `"SM005"` <-> `"sm005"`).
 *
 * @param {string | number} rawCode
 * @returns {string[]}
 */
const buildPersonCodeVariants = (rawCode) => {
  const clean = String(rawCode ?? '').trim();
  if (!clean) return [];
  const upper = clean.toUpperCase();
  const variants = new Set([clean, upper, clean.toLowerCase()]);
  if (/^\d+$/.test(upper)) {
    const stripped = String(Number.parseInt(upper, 10));
    variants.add(stripped);
    variants.add(stripped.padStart(3, '0'));
    variants.add(stripped.padStart(4, '0'));
  }
  return [...variants].filter(Boolean);
};

module.exports = {
  UNIFIED_PERSON_SEQUENCE_BUCKET,
  MAX_DEVICE_INT32_ID,
  deriveAcademicSchoolYear,
  resolveEffectiveStudentSchoolYear,
  resolveSchoolYearPrefix,
  formatSchoolYearStudentCode,
  normalizePersonCode,
  buildPersonCodeVariants,
  assertPersonCodeAvailable,
  generateNextPersonCode,
  generateNextStudentCodeBySchoolYear,
  previewSequentialStudentCodes
};
