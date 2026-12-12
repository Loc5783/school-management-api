'use strict';

/**
 * @fileoverview Bộ hằng số Enum chuẩn hóa toàn hệ thống Mầm non (`preschoolEnums`).
 *
 * Mục tiêu kiến trúc:
 * - Loại bỏ nhập liệu tự do (free-text) dễ gây sai lệch quy trình và gãy mối quan hệ dữ liệu
 *   giữa Tài khoản (`User`), Hồ sơ Nhân sự (`Employee`), Lớp học (`Classroom`), Học sinh (`Student`)
 *   và Thiết bị chấm công (`TimekeepingDevice`).
 * - Hỗ trợ hàm chuẩn hóa thông minh (`normalize*`) để tự động ánh xạ cả dữ liệu cũ tiếng Việt
 *   sang mã Enum chuẩn mà không làm gãy dữ liệu lịch sử.
 */

// 1. TỔ / BỘ PHẬN CHUYÊN MÔN TRONG TRƯỜNG MẦM NON
const STAFF_POSITION_LABELS = Object.freeze({
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó Hiệu trưởng',
  general_supervisor: 'Tổng phụ trách',
  youth_leader: 'Tổng phụ trách',
  head_teacher: 'Tổ trưởng chuyên môn',
  teacher: 'Giáo viên đứng lớp',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán học phí',
  hr: 'Nhân sự (HR)',
  office_admin: 'Hành chính – Văn thư',
  head_chef: 'Trưởng bếp',
  chef: 'Đầu bếp chính',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  nurse: 'Nhân viên Y tế',
  security: 'Nhân viên Bảo vệ',
  cleaner: 'Nhân viên Tạp vụ / Lao công',
  maintenance: 'Nhân viên Kỹ thuật / Bảo trì',
  driver: 'Tài xế đưa đón',
  guard: 'Nhân viên Vận hành / Bảo vệ',
  admin: 'Quản trị trường'
});

const DEPARTMENT_LABELS = Object.freeze({
  BOARD_OF_DIRECTORS: 'Ban Giám hiệu',
  NURSERY_BLOCK: 'Tổ Nhà trẻ (6 – 36 tháng)',
  KINDERGARTEN_BLOCK: 'Tổ Mẫu giáo (3 – 6 tuổi)',
  SUBJECT_COORDINATION: 'Tổ Chuyên môn, Năng khiếu & Sự kiện',
  FINANCE_ACCOUNTING: 'Tổ Tài chính – Kế toán',
  HR_ADMINISTRATION: 'Tổ Nhân sự – Hành chính – Văn thư',
  BOARDING_KITCHEN: 'Tổ Bếp ăn Bán trú & Dinh dưỡng',
  HEALTH_MEDICAL: 'Tổ Y tế Học đường',
  SECURITY_OPERATIONS: 'Tổ An ninh – Bảo trì – Đưa đón & Tạp vụ'
});

const DEPARTMENT_ENUM = Object.freeze(['', ...Object.keys(DEPARTMENT_LABELS)]);

const DEFAULT_DEPARTMENT_BY_POSITION = Object.freeze({
  principal: 'BOARD_OF_DIRECTORS',
  vice_principal: 'BOARD_OF_DIRECTORS',
  general_supervisor: 'SUBJECT_COORDINATION',
  youth_leader: 'SUBJECT_COORDINATION',
  head_teacher: 'SUBJECT_COORDINATION',
  teacher: 'KINDERGARTEN_BLOCK',
  assistant_teacher: 'NURSERY_BLOCK',
  chief_accountant: 'FINANCE_ACCOUNTING',
  accountant: 'FINANCE_ACCOUNTING',
  hr: 'HR_ADMINISTRATION',
  office_admin: 'HR_ADMINISTRATION',
  head_chef: 'BOARDING_KITCHEN',
  chef: 'BOARDING_KITCHEN',
  kitchen_helper: 'BOARDING_KITCHEN',
  nurse: 'HEALTH_MEDICAL',
  security: 'SECURITY_OPERATIONS',
  cleaner: 'SECURITY_OPERATIONS',
  maintenance: 'SECURITY_OPERATIONS',
  driver: 'SECURITY_OPERATIONS'
});

const normalizeDepartmentCode = (rawInput, fallbackPosition = '') => {
  const val = String(rawInput || '').trim();
  if (val && Object.hasOwn(DEPARTMENT_LABELS, val)) {
    return val;
  }
  if (val) {
    const lower = val.toLowerCase();
    for (const [code, label] of Object.entries(DEPARTMENT_LABELS)) {
      if (label.toLowerCase() === lower) return code;
    }
    if (/giám hiệu|hiệu trưởng|ban giám đốc/i.test(val)) return 'BOARD_OF_DIRECTORS';
    if (/nhà trẻ/i.test(val)) return 'NURSERY_BLOCK';
    if (/mẫu giáo|chồi|lá|mầm/i.test(val)) return 'KINDERGARTEN_BLOCK';
    if (/chuyên môn|tổng phụ trách|năng khiếu/i.test(val)) return 'SUBJECT_COORDINATION';
    if (/kế toán|tài chính|thu ngân/i.test(val)) return 'FINANCE_ACCOUNTING';
    if (/nhân sự|hành chính|văn thư|hr/i.test(val)) return 'HR_ADMINISTRATION';
    if (/bếp|dinh dưỡng|cấp dưỡng|bán trú/i.test(val)) return 'BOARDING_KITCHEN';
    if (/y tế|điều dưỡng/i.test(val)) return 'HEALTH_MEDICAL';
    if (/bảo vệ|an ninh|tạp vụ|lao công|kỹ thuật|tài xế|vận hành/i.test(val)) return 'SECURITY_OPERATIONS';
  }
  return DEFAULT_DEPARTMENT_BY_POSITION[fallbackPosition] || '';
};

const getDepartmentLabel = (code, fallbackPosition = '') => {
  const norm = normalizeDepartmentCode(code, fallbackPosition);
  return DEPARTMENT_LABELS[norm] || '';
};

// 2. TRÌNH ĐỘ / BẰNG CẤP CHUYÊN MÔN
const DEGREE_LABELS = Object.freeze({
  postgraduate: 'Thạc sĩ / Sau đại học',
  bachelor: 'Đại học / Cử nhân',
  college: 'Cao đẳng Sư phạm / Chuyên ngành',
  intermediate: 'Trung cấp Chuyên nghiệp',
  vocational: 'Sơ cấp / Chứng chỉ nghề',
  high_school: 'Trung học phổ thông',
  other: 'Khác'
});

const DEGREE_ENUM = Object.freeze(['', ...Object.keys(DEGREE_LABELS)]);

const normalizeDegreeCode = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  if (Object.hasOwn(DEGREE_LABELS, val)) return val;
  const lower = val.toLowerCase();
  for (const [code, label] of Object.entries(DEGREE_LABELS)) {
    if (label.toLowerCase() === lower) return code;
  }
  if (/thạc sĩ|tiến sĩ|sau đại học/i.test(val)) return 'postgraduate';
  if (/đại học|cử nhân|kỹ sư/i.test(val)) return 'bachelor';
  if (/cao đẳng/i.test(val)) return 'college';
  if (/trung cấp/i.test(val)) return 'intermediate';
  if (/chứng chỉ|sơ cấp|nghề/i.test(val)) return 'vocational';
  if (/thpt|phổ thông|12\/12/i.test(val)) return 'high_school';
  return 'other';
};

// 3. MỐI QUAN HỆ GIA ĐÌNH & NGƯỜI LIÊN HỆ KHẨN CẤP (NHÂN SỰ)
const FAMILY_RELATION_LABELS = Object.freeze({
  spouse: 'Vợ / Chồng',
  father: 'Bố đẻ / Bố chồng / Bố vợ',
  mother: 'Mẹ đẻ / Mẹ chồng / Mẹ vợ',
  child: 'Con ruột',
  sibling: 'Anh / Chị / Em ruột',
  grandparent: 'Ông / Bà',
  guardian: 'Người giám hộ',
  relative: 'Họ hàng / Người thân',
  other: 'Khác'
});

const FAMILY_RELATION_ENUM = Object.freeze(['', ...Object.keys(FAMILY_RELATION_LABELS)]);

const normalizeFamilyRelationCode = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  if (Object.hasOwn(FAMILY_RELATION_LABELS, val)) return val;
  if (/^(vợ|chồng|vo|chong|spouse)$/i.test(val)) return 'spouse';
  if (/^(bố|cha|ba|bo)$/i.test(val) || /bố /i.test(val)) return 'father';
  if (/^(mẹ|má|me)$/i.test(val) || /mẹ /i.test(val)) return 'mother';
  if (/^con/i.test(val)) return 'child';
  if (/anh|chị|em/i.test(val)) return 'sibling';
  if (/ông|bà/i.test(val)) return 'grandparent';
  if (/giám hộ/i.test(val)) return 'guardian';
  if (/người thân|họ hàng|cô|dì|chú|bác/i.test(val)) return 'relative';
  return 'other';
};

// 4. NƠI CẤP CCCD CHUẨN TẠI VIỆT NAM
const ID_CARD_ISSUE_PLACE_LABELS = Object.freeze({
  CUC_CS_QLHC_TTXH: 'Cục Cảnh sát QLHC về TTXH',
  BO_CONG_AN: 'Bộ Công an',
  CONG_AN_TINH_TP: 'Công an Tỉnh / Thành phố',
  OTHER: 'Cơ quan cấp khác'
});

const ID_CARD_ISSUE_PLACE_ENUM = Object.freeze(['', ...Object.keys(ID_CARD_ISSUE_PLACE_LABELS)]);

const normalizeIdCardIssuePlace = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  if (Object.hasOwn(ID_CARD_ISSUE_PLACE_LABELS, val)) return val;
  if (/cục cảnh sát|qlhc|ttxh/i.test(val)) return 'CUC_CS_QLHC_TTXH';
  if (/bộ công an/i.test(val)) return 'BO_CONG_AN';
  if (/công an/i.test(val)) return 'CONG_AN_TINH_TP';
  return 'OTHER';
};

// 5. NGÂN HÀNG NHẬN LƯƠNG CHUẨN VIỆT NAM
const BANK_LABELS = Object.freeze({
  VCB: 'Vietcombank',
  BIDV: 'BIDV',
  CTG: 'VietinBank',
  VBA: 'Agribank',
  MBB: 'MB Bank',
  TCB: 'Techcombank',
  ACB: 'ACB',
  VPB: 'VPBank',
  TPB: 'TPBank',
  STB: 'Sacombank',
  VIB: 'VIB',
  SHB: 'SHB',
  HDB: 'HDBank',
  MSB: 'MSB',
  OCB: 'OCB',
  SSB: 'SeABank',
  LPB: 'LPBank',
  EIB: 'Eximbank',
  OTHER: 'Ngân hàng khác'
});

const BANK_ENUM = Object.freeze(['', ...Object.keys(BANK_LABELS)]);

const normalizeBankCode = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  const upper = val.toUpperCase();
  if (Object.hasOwn(BANK_LABELS, upper)) return upper;
  for (const [code, label] of Object.entries(BANK_LABELS)) {
    if (label.toLowerCase() === val.toLowerCase()) return code;
  }
  if (/vietcombank|ngoại thương|vcb/i.test(val)) return 'VCB';
  if (/bidv|đầu tư và phát triển/i.test(val)) return 'BIDV';
  if (/vietinbank|công thương|ctg/i.test(val)) return 'CTG';
  if (/agribank|nông nghiệp/i.test(val)) return 'VBA';
  if (/\bmb\b|quân đội|mbbank/i.test(val)) return 'MBB';
  if (/techcombank|kỹ thương|tcb/i.test(val)) return 'TCB';
  if (/\bacb\b|á châu/i.test(val)) return 'ACB';
  if (/vpbank|việt nam thịnh vượng/i.test(val)) return 'VPB';
  if (/tpbank|tiên phong/i.test(val)) return 'TPB';
  if (/sacombank|sài gòn thương tín/i.test(val)) return 'STB';
  return 'OTHER';
};

// 6. DÂN TỘC VIỆT NAM
const ETHNICITY_ENUM = Object.freeze([
  '',
  'Kinh',
  'Tày',
  'Thái',
  'Mường',
  'Khmer',
  'Hoa',
  'Nùng',
  "H'Mông",
  'Dao',
  'Gia Rai',
  'Ê Đê',
  'Ba Na',
  'Xơ Đăng',
  'Sán Chay',
  'Cơ Ho',
  'Chăm',
  'Sán Dìu',
  'Hrê',
  'Khác'
]);

const normalizeEthnicity = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return 'Kinh';
  const found = ETHNICITY_ENUM.find((item) => item.toLowerCase() === val.toLowerCase());
  return found || 'Khác';
};

// 7. QUAN HỆ NGƯỜI ĐÓN TRẺ, PHỤ HUYNH & LIÊN HỆ KHẨN CẤP HỌC SINH
const BLOOD_TYPE_ENUM = Object.freeze([
  '',
  'A',
  'B',
  'AB',
  'O',
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-'
]);

const normalizeBloodType = (rawInput) => {
  const val = String(rawInput || '')
    .replace(/^nhóm(\s+máu)?\s+/i, '')
    .trim()
    .toUpperCase();
  if (!val) return '';
  return BLOOD_TYPE_ENUM.includes(val) ? val : '';
};

const PARENT_RELATION_ENUM = Object.freeze(['father', 'mother', 'guardian']);

const normalizeParentRelation = (rawInput) => {
  const val = String(rawInput || '').trim().toLowerCase();
  if (val === 'father' || /^(bố|cha|ba)$/i.test(val)) return 'father';
  if (val === 'mother' || /^(mẹ|má)$/i.test(val)) return 'mother';
  return 'guardian';
};

const normalizeMaritalStatus = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  const lower = val.toLowerCase();
  if (['single', 'married', 'other'].includes(lower)) return lower;
  if (/độc thân|chưa kết hôn/i.test(val)) return 'single';
  if (/kết hôn|có gia đình|lập gia đình/i.test(val)) return 'married';
  return 'other';
};

const PICKER_RELATION_ENUM = Object.freeze([
  '',
  'Bố',
  'Mẹ',
  'Ông nội',
  'Bà nội',
  'Ông ngoại',
  'Bà ngoại',
  'Ông',
  'Bà',
  'Anh/Chị ruột',
  'Cô/Dì/Chú/Bác',
  'Người giám hộ',
  'Người thân',
  'Phụ huynh',
  'Khác',
  'father',
  'mother',
  'guardian'
]);

const normalizePickerRelation = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return 'Người thân';
  const lower = val.toLowerCase();
  // Ưu tiên dịch các mã tiếng Anh hoặc nhãn chung sang tiếng Việt chuẩn trước khi lưu CSDL
  if (lower === 'father') return 'Bố';
  if (lower === 'mother') return 'Mẹ';
  if (lower === 'guardian') return 'Người giám hộ';
  if (lower === 'phụ huynh' || lower === 'parent') return 'Người thân';
  const exact = PICKER_RELATION_ENUM.find((item) => item && item.toLowerCase() === lower);
  if (exact) return exact;
  if (/bố|cha|ba/i.test(val)) return 'Bố';
  if (/mẹ|má/i.test(val)) return 'Mẹ';
  if (/ông nội/i.test(val)) return 'Ông nội';
  if (/bà nội/i.test(val)) return 'Bà nội';
  if (/ông ngoại/i.test(val)) return 'Ông ngoại';
  if (/bà ngoại/i.test(val)) return 'Bà ngoại';
  if (/ông/i.test(val)) return 'Ông';
  if (/bà/i.test(val)) return 'Bà';
  if (/anh|chị/i.test(val)) return 'Anh/Chị ruột';
  if (/cô|dì|chú|bác/i.test(val)) return 'Cô/Dì/Chú/Bác';
  if (/giám hộ/i.test(val)) return 'Người giám hộ';
  return 'Người thân';
};

// 8. PHƯƠNG TIỆN ĐƯA ĐÓN
const VEHICLE_TYPE_ENUM = Object.freeze([
  '',
  'Xe máy',
  'Ô tô',
  'Xe đạp / Xe điện',
  'Đi bộ',
  'Khác'
]);

const normalizeVehicleType = (rawInput) => {
  const val = String(rawInput || '').trim();
  if (!val) return '';
  const exact = VEHICLE_TYPE_ENUM.find((item) => item.toLowerCase() === val.toLowerCase());
  if (exact) return exact;
  if (/máy|motorbike|motorcycle|scooter|honda|yamaha|vision|lead|sh/i.test(val)) return 'Xe máy';
  if (/ô tô|oto|hơi|car/i.test(val)) return 'Ô tô';
  if (/đạp|điện|bicycle|electric_bike|ebike/i.test(val)) return 'Xe đạp / Xe điện';
  if (/đi bộ|walking|walk/i.test(val)) return 'Đi bộ';
  return 'Khác';
};

// 9. HỒ SƠ SỨC KHỎE ĐỊNH KỲ & DANH MỤC ĐA PHƯƠNG TIỆN NHÂN SỰ MẦM NON
const HR_HEALTH_STATUS_LABELS = Object.freeze({
  fit: 'Đủ sức khỏe công tác',
  monitoring: 'Cần theo dõi định kỳ',
  expired: 'Chưa khám / Quá hạn khám'
});

const HR_HEALTH_STATUS_ENUM = Object.freeze(['', ...Object.keys(HR_HEALTH_STATUS_LABELS)]);

const normalizeHrHealthStatus = (rawInput) => {
  const val = String(rawInput || '').trim().toLowerCase();
  if (!val) return '';
  if (Object.hasOwn(HR_HEALTH_STATUS_LABELS, val)) return val;
  if (/đủ sức khỏe|đạt|bình thường|tốt|loại 1|loại 2/i.test(val)) return 'fit';
  if (/theo dõi|lưu ý/i.test(val)) return 'monitoring';
  if (/quá hạn|hết hạn|chưa khám/i.test(val)) return 'expired';
  return '';
};

const HR_MEDIA_CATEGORY_LABELS = Object.freeze({
  AVATAR: 'Ảnh thẻ / Chân dung nhân sự',
  ID_CARD_FRONT: 'CCCD mặt trước',
  ID_CARD_BACK: 'CCCD mặt sau',
  DEGREE_CERT: 'Bằng cấp chuyên môn',
  PEDAGOGICAL_CERT: 'Chứng chỉ Sư phạm Mầm non / VSATTP',
  HEALTH_CERT: 'Giấy khám sức khỏe định kỳ',
  LABOR_CONTRACT: 'Hợp đồng lao động / Quyết định',
  TEACHING_DEMO: 'Video / Audio tiết dạy & Hồ sơ năng lực',
  OTHER: 'Tài liệu / Minh chứng khác'
});

const HR_MEDIA_CATEGORY_ENUM = Object.freeze(Object.keys(HR_MEDIA_CATEGORY_LABELS));

const normalizeHrMediaCategory = (rawInput) => {
  const val = String(rawInput || '').trim().toUpperCase();
  return Object.hasOwn(HR_MEDIA_CATEGORY_LABELS, val) ? val : 'OTHER';
};

/**
 * Chuẩn hóa tên Phân hiệu (`campus`) bám sát danh sách Phân hiệu đã khai báo của Trường (`Tenant.campuses`),
 * ngăn lỗi người dùng điền nhầm Tên Trường vào ô Phân hiệu làm đứt gãy liên kết với Lớp học & Máy chấm công.
 *
 * @param {object | null} tenantDoc
 * @param {string | undefined} rawCampus
 * @returns {{ campusName: string, validCampusNames: string[] }}
 */
const resolveValidTenantCampus = (tenantDoc, rawCampus, options = {}) => {
  const strict = Boolean(options?.strict);
  const declaredObjs = Array.isArray(tenantDoc?.campuses)
    ? tenantDoc.campuses
        .filter((c) => c && c.isActive !== false && String(c.name || '').trim())
        .map((c) => ({
          code: String(c.code || 'CS-CHINH').trim().toUpperCase(),
          name: String(c.name).trim()
        }))
    : [];

  const validCampuses = declaredObjs.length > 0
    ? declaredObjs
    : [{ code: 'CS-CHINH', name: 'Cơ sở chính' }];
  const validCampusNames = [...new Set(validCampuses.map((c) => c.name))];
  const defaultCampusObj = validCampuses[0] || { code: 'CS-CHINH', name: 'Cơ sở chính' };

  const clean = String(rawCampus || '').trim();
  if (!clean) {
    return {
      campusCode: defaultCampusObj.code,
      campusName: defaultCampusObj.name,
      validCampusNames,
      validCampuses
    };
  }

  // Tương thích ngược khi phân hiệu gốc CS-CHINH đã được đổi tên (ví dụ "Phân hiệu Trung tâm") nhưng form gửi mặc định "Cơ sở chính"
  if (clean.toLowerCase() === 'cơ sở chính') {
    const mainObj = validCampuses.find((c) => c.code === 'CS-CHINH') || defaultCampusObj;
    return {
      campusCode: mainObj.code,
      campusName: mainObj.name,
      validCampusNames,
      validCampuses
    };
  }

  // Nếu gửi trùng tên trường, tự động đưa về phân hiệu mặc định của trường
  if (tenantDoc?.name && clean.toLowerCase() === String(tenantDoc.name).trim().toLowerCase()) {
    return {
      campusCode: defaultCampusObj.code,
      campusName: defaultCampusObj.name,
      validCampusNames,
      validCampuses
    };
  }

  const matched = validCampuses.find(
    (c) => c.name.toLowerCase() === clean.toLowerCase() || c.code.toLowerCase() === clean.toLowerCase()
  );

  if (matched) {
    return {
      campusCode: matched.code,
      campusName: matched.name,
      validCampusNames,
      validCampuses
    };
  }

  if (strict) {
    const err = new Error(
      `Phân hiệu "${clean}" không tồn tại hoặc đang tạm ngưng trong danh sách phân hiệu của trường. Vui lòng chọn từ danh sách: ${validCampusNames.join(', ')}.`
    );
    err.statusCode = 422;
    err.code = 'INVALID_CAMPUS';
    throw err;
  }

  return {
    campusCode: defaultCampusObj.code,
    campusName: clean.slice(0, 120),
    validCampusNames,
    validCampuses
  };
};

module.exports = {
  STAFF_POSITION_LABELS,
  DEPARTMENT_LABELS,
  DEPARTMENT_ENUM,
  DEFAULT_DEPARTMENT_BY_POSITION,
  normalizeDepartmentCode,
  getDepartmentLabel,
  DEGREE_LABELS,
  DEGREE_ENUM,
  normalizeDegreeCode,
  FAMILY_RELATION_LABELS,
  FAMILY_RELATION_ENUM,
  normalizeFamilyRelationCode,
  ID_CARD_ISSUE_PLACE_LABELS,
  ID_CARD_ISSUE_PLACE_ENUM,
  normalizeIdCardIssuePlace,
  BANK_LABELS,
  BANK_ENUM,
  normalizeBankCode,
  ETHNICITY_ENUM,
  normalizeEthnicity,
  BLOOD_TYPE_ENUM,
  normalizeBloodType,
  PARENT_RELATION_ENUM,
  normalizeParentRelation,
  normalizeMaritalStatus,
  PICKER_RELATION_ENUM,
  normalizePickerRelation,
  VEHICLE_TYPE_ENUM,
  normalizeVehicleType,
  HR_HEALTH_STATUS_LABELS,
  HR_HEALTH_STATUS_ENUM,
  normalizeHrHealthStatus,
  HR_MEDIA_CATEGORY_LABELS,
  HR_MEDIA_CATEGORY_ENUM,
  normalizeHrMediaCategory,
  resolveValidTenantCampus
};

