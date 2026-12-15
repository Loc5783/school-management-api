/**
 * @fileoverview Danh mục Option chuẩn hóa phía Frontend đồng bộ 1-1 với Enum CSDL (`backend/src/constants/preschoolEnums.js`).
 *
 * Dùng thống nhất trên các Modal Cấp tài khoản, Hồ sơ Nhân sự, Hồ sơ Cá nhân, Lớp học và Đón trả trẻ
 * để người dùng chỉ cần bấm chọn thay vì gõ tay tự do gây lệch mối quan hệ dữ liệu.
 */

export const DEPARTMENT_OPTIONS = [
  { value: 'BOARD_OF_DIRECTORS', label: 'Ban Giám hiệu' },
  { value: 'NURSERY_BLOCK', label: 'Tổ Nhà trẻ (6 – 36 tháng)' },
  { value: 'KINDERGARTEN_BLOCK', label: 'Tổ Mẫu giáo (3 – 6 tuổi)' },
  { value: 'SUBJECT_COORDINATION', label: 'Tổ Chuyên môn, Năng khiếu & Sự kiện' },
  { value: 'FINANCE_ACCOUNTING', label: 'Tổ Tài chính – Kế toán' },
  { value: 'HR_ADMINISTRATION', label: 'Tổ Nhân sự – Hành chính – Văn thư' },
  { value: 'BOARDING_KITCHEN', label: 'Tổ Bếp ăn Bán trú & Dinh dưỡng' },
  { value: 'HEALTH_MEDICAL', label: 'Tổ Y tế Học đường' },
  { value: 'SECURITY_OPERATIONS', label: 'Tổ An ninh – Bảo trì – Đưa đón & Tạp vụ' }
];

export const DEFAULT_DEPARTMENT_BY_POSITION = {
  campus_admin: 'BOARD_OF_DIRECTORS',
  principal: 'BOARD_OF_DIRECTORS',
  vice_principal: 'BOARD_OF_DIRECTORS',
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
};

export function resolveDepartmentCode(rawCodeOrName, fallbackPosition = '') {
  const clean = String(rawCodeOrName || '').trim();
  if (clean) {
    const byCode = DEPARTMENT_OPTIONS.find((item) => item.value === clean);
    if (byCode) return byCode.value;
    const byLabel = DEPARTMENT_OPTIONS.find((item) => item.label.toLowerCase() === clean.toLowerCase());
    if (byLabel) return byLabel.value;
    if (/giám hiệu|hiệu trưởng|ban giám đốc/i.test(clean)) return 'BOARD_OF_DIRECTORS';
    if (/nhà trẻ/i.test(clean)) return 'NURSERY_BLOCK';
    if (/mẫu giáo|chồi|lá|mầm/i.test(clean)) return 'KINDERGARTEN_BLOCK';
    if (/chuyên môn|tổng phụ trách|năng khiếu/i.test(clean)) return 'SUBJECT_COORDINATION';
    if (/kế toán|tài chính|thu ngân/i.test(clean)) return 'FINANCE_ACCOUNTING';
    if (/nhân sự|hành chính|văn thư|hr/i.test(clean)) return 'HR_ADMINISTRATION';
    if (/bếp|dinh dưỡng|cấp dưỡng|bán trú/i.test(clean)) return 'BOARDING_KITCHEN';
    if (/y tế|điều dưỡng/i.test(clean)) return 'HEALTH_MEDICAL';
    if (/bảo vệ|an ninh|tạp vụ|lao công|kỹ thuật|tài xế|vận hành/i.test(clean)) return 'SECURITY_OPERATIONS';
  }
  return DEFAULT_DEPARTMENT_BY_POSITION[fallbackPosition] || 'KINDERGARTEN_BLOCK';
}

export function getDepartmentLabel(codeOrName, fallbackPosition = '') {
  if (!codeOrName && !fallbackPosition) return '';
  const code = resolveDepartmentCode(codeOrName, fallbackPosition);
  return DEPARTMENT_OPTIONS.find((item) => item.value === code)?.label || String(codeOrName || '');
}

export const DEGREE_OPTIONS = [
  { value: '', label: '-- Chọn trình độ chuyên môn --' },
  { value: 'postgraduate', label: 'Thạc sĩ / Sau đại học' },
  { value: 'bachelor', label: 'Đại học / Cử nhân' },
  { value: 'college', label: 'Cao đẳng Sư phạm / Chuyên ngành' },
  { value: 'intermediate', label: 'Trung cấp Chuyên nghiệp' },
  { value: 'vocational', label: 'Sơ cấp / Chứng chỉ nghề' },
  { value: 'high_school', label: 'Trung học phổ thông (12/12)' },
  { value: 'other', label: 'Khác' }
];

export function formatDegreeLabel(val) {
  if (!val) return '';
  return DEGREE_OPTIONS.find((item) => item.value === val)?.label || val;
}

export const ID_CARD_ISSUE_PLACE_OPTIONS = [
  { value: '', label: '-- Chọn cơ quan cấp CCCD --' },
  { value: 'CUC_CS_QLHC_TTXH', label: 'Cục Cảnh sát QLHC về TTXH' },
  { value: 'BO_CONG_AN', label: 'Bộ Công an' },
  { value: 'CONG_AN_TINH_TP', label: 'Công an Tỉnh / Thành phố' },
  { value: 'OTHER', label: 'Cơ quan cấp khác' }
];

export function formatIdCardIssuePlaceLabel(val) {
  if (!val) return '';
  return ID_CARD_ISSUE_PLACE_OPTIONS.find((item) => item.value === val)?.label || val;
}

export const FAMILY_RELATION_OPTIONS = [
  { value: '', label: '-- Chọn mối quan hệ --' },
  { value: 'spouse', label: 'Vợ / Chồng' },
  { value: 'father', label: 'Bố' },
  { value: 'mother', label: 'Mẹ' },
  { value: 'sibling', label: 'Anh / Chị / Em ruột' },
  { value: 'child', label: 'Con ruột' },
  { value: 'grandparent', label: 'Ông / Bà' },
  { value: 'guardian', label: 'Người giám hộ' },
  { value: 'relative', label: 'Họ hàng / Người thân' },
  { value: 'other', label: 'Khác' }
];

export function formatFamilyRelationLabel(val) {
  if (!val) return '';
  return FAMILY_RELATION_OPTIONS.find((item) => item.value === val)?.label || val;
}

export const BANK_OPTIONS = [
  { value: '', label: '-- Chọn ngân hàng nhận lương --' },
  { value: 'VCB', label: 'Vietcombank (VCB)' },
  { value: 'BIDV', label: 'BIDV' },
  { value: 'CTG', label: 'VietinBank' },
  { value: 'VBA', label: 'Agribank' },
  { value: 'MBB', label: 'MB Bank' },
  { value: 'TCB', label: 'Techcombank' },
  { value: 'ACB', label: 'ACB' },
  { value: 'VPB', label: 'VPBank' },
  { value: 'TPB', label: 'TPBank' },
  { value: 'STB', label: 'Sacombank' },
  { value: 'VIB', label: 'VIB' },
  { value: 'SHB', label: 'SHB' },
  { value: 'HDB', label: 'HDBank' },
  { value: 'MSB', label: 'MSB' },
  { value: 'OCB', label: 'OCB' },
  { value: 'SSB', label: 'SeABank' },
  { value: 'LPB', label: 'LPBank' },
  { value: 'EIB', label: 'Eximbank' },
  { value: 'OTHER', label: 'Ngân hàng khác' }
];

export function formatBankLabel(val) {
  if (!val) return '';
  return BANK_OPTIONS.find((item) => item.value === val)?.label || val;
}

export const ETHNICITY_OPTIONS = [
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
];

export const PICKER_RELATION_OPTIONS = [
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
  'Khác'
];

export function formatPickerRelationLabel(val) {
  if (!val) return '';
  const clean = String(val).trim();
  const lower = clean.toLowerCase();
  if (lower === 'father') return 'Bố';
  if (lower === 'mother') return 'Mẹ';
  if (lower === 'guardian') return 'Người giám hộ';
  if (lower === 'parent' || lower === 'phụ huynh') return 'Người thân';
  return clean;
}

export const VEHICLE_TYPE_OPTIONS = [
  { value: '', label: '-- Chọn phương tiện --' },
  { value: 'Xe máy', label: 'Xe máy' },
  { value: 'Ô tô', label: 'Ô tô' },
  { value: 'Xe đạp / Xe điện', label: 'Xe đạp / Xe điện' },
  { value: 'Đi bộ', label: 'Đi bộ' },
  { value: 'Khác', label: 'Khác' }
];

export const SCHOOL_YEAR_OPTIONS = [
  '2024-2025',
  '2025-2026',
  '2026-2027',
  '2027-2028',
  '2028-2029'
];

export const HR_HEALTH_STATUS_OPTIONS = [
  { value: '', label: '-- Chọn tình trạng sức khỏe định kỳ --' },
  { value: 'fit', label: 'Đủ sức khỏe công tác' },
  { value: 'monitoring', label: 'Cần theo dõi định kỳ' },
  { value: 'expired', label: 'Chưa khám / Quá hạn khám định kỳ' }
];

export function formatHrHealthStatusLabel(val) {
  if (!val) return 'Chưa cập nhật';
  return HR_HEALTH_STATUS_OPTIONS.find((item) => item.value === val)?.label || val;
}

export const PEDAGOGICAL_CERT_SUGGESTIONS = [
  'Chứng chỉ Nghiệp vụ Sư phạm Mầm non',
  'Chứng chỉ Bảo mẫu – Chăm sóc Giáo dục trẻ',
  'Giấy xác nhận Tập huấn VSATTP Bếp bán trú',
  'Chứng chỉ Quản lý Giáo dục Mầm non',
  'Chứng chỉ Sơ cấp cứu Học đường',
  'Chứng chỉ Kế toán trưởng',
  'Chưa yêu cầu / Đang bổ sung'
];

export const HR_MEDIA_CATEGORY_OPTIONS = [
  { value: 'AVATAR', label: 'Ảnh thẻ / Chân dung nhân sự' },
  { value: 'ID_CARD_FRONT', label: 'CCCD mặt trước' },
  { value: 'ID_CARD_BACK', label: 'CCCD mặt sau' },
  { value: 'DEGREE_CERT', label: 'Bằng cấp chuyên môn' },
  { value: 'PEDAGOGICAL_CERT', label: 'Chứng chỉ Sư phạm Mầm non / VSATTP' },
  { value: 'HEALTH_CERT', label: 'Giấy khám sức khỏe định kỳ' },
  { value: 'LABOR_CONTRACT', label: 'Hợp đồng lao động / Quyết định (PDF/Ảnh)' },
  { value: 'TEACHING_DEMO', label: 'Video / Audio tiết dạy & Hồ sơ năng lực' },
  { value: 'OTHER', label: 'Tài liệu / Minh chứng khác' }
];

export function formatHrMediaCategoryLabel(val) {
  if (!val) return 'Tài liệu khác';
  return HR_MEDIA_CATEGORY_OPTIONS.find((item) => item.value === val)?.label || val;
}

/**
 * Lấy danh sách tên Phân hiệu (`campuses`) chuẩn của trường từ `tenant` lưu cục bộ hoặc API,
 * đảm bảo mặc định luôn là `'Cơ sở chính'` thay vì lấy nhầm tên đầy đủ của trường.
 *
 * @param {object | null} tenantObj
 * @param {Array<string | object>} [extraCampuses]
 * @returns {string[]}
 */
export function buildCampusOptions(tenantObj = null, extraCampuses = [], userObj = null) {
  let currentUser = userObj;
  if (!currentUser && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('user');
      currentUser = raw ? JSON.parse(raw) : null;
    } catch {
      currentUser = null;
    }
  }

  // Tài khoản khóa theo Phân hiệu con: chỉ hiển thị duy nhất phân hiệu được giao
  const ctx = currentUser?.campusContext;
  if (ctx?.isBranchLocked && ctx?.campusName) {
    return [String(ctx.campusName).trim()];
  }
  if (
    currentUser?.campusScope === 'campus' &&
    currentUser?.campus &&
    String(currentUser?.campusCode || '').toUpperCase() !== 'CS-CHINH'
  ) {
    return [String(currentUser.campus).trim()];
  }

  const schoolFullName = String(tenantObj?.name || '').trim().toLowerCase();
  const names = new Set();

  if (Array.isArray(tenantObj?.campuses)) {
    tenantObj.campuses.forEach((c) => {
      const n = String(c?.name || c || '').trim();
      if (n && c?.isActive !== false && !c?.platformLocked && n.toLowerCase() !== schoolFullName) {
        names.add(n);
      }
    });
  }

  if (Array.isArray(extraCampuses)) {
    extraCampuses.forEach((c) => {
      const n = String(c?.name || c || '').trim();
      if (n && c?.isActive !== false && !c?.platformLocked && n.toLowerCase() !== schoolFullName) {
        names.add(n);
      }
    });
  }

  if (names.size === 0) {
    names.add('Cơ sở chính');
  }
  return [...names];
}

export const AGE_GROUP_OPTIONS = [
  { value: '6-12m', label: 'Nhà trẻ 6–12 tháng' },
  { value: '1-2', label: 'Nhà trẻ 12–24 tháng (1–2 tuổi)' },
  { value: '2-3', label: 'Nhà trẻ 24–36 tháng (2–3 tuổi)' },
  { value: '3-4', label: 'Mẫu giáo bé 3–4 tuổi' },
  { value: '4-5', label: 'Mẫu giáo nhỡ 4–5 tuổi' },
  { value: '5-6', label: 'Mẫu giáo lớn 5–6 tuổi' }
];

export function formatAgeGroupLabel(ageGroup) {
  if (!ageGroup) return '';
  const found = AGE_GROUP_OPTIONS.find((opt) => opt.value === ageGroup);
  return found ? found.label : `${ageGroup} tuổi`;
}

