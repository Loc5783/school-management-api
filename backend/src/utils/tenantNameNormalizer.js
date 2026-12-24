'use strict';

/**
 * @fileoverview [P3-12] Bộ chuẩn hóa viết hoa Tên trường học Tiếng Việt & phân biệt trường trùng tên.
 * - Sửa các tên trường nhập chữ thường kiểu "Cao đẳng hàng hải việt nam" -> "Cao đẳng Hàng hải Việt Nam".
 * - Phát hiện các trường trùng tên (ví dụ hai trường cùng tên "Sao Mai") và gắn kèm Mã trường / Địa chỉ
 *   để người vận hành không bao giờ nhầm lẫn giữa hai đơn vị.
 */

const ACRONYM_WORDS = new Set([
  'FPT', 'THPT', 'THCS', 'MN', 'GD', 'ĐT', 'TP', 'TPHCM', 'HCM', 'HN',
  'VN', 'SAAS', 'CS', 'CS1', 'CS2', 'CS3', 'CN', 'CN1', 'CN2', 'PH',
  'QT', 'BC', 'DL', 'QA', 'QC', 'UAT', 'IT', 'AI'
]);

const PROPER_PHRASE_REPLACEMENTS = [
  { pattern: /\bkindexa\b/giu, replacement: 'Kindexa' },
  { pattern: /\bviệt\s+nam\b/giu, replacement: 'Việt Nam' },
  { pattern: /\bhà\s+nội\b/giu, replacement: 'Hà Nội' },
  { pattern: /\bhải\s+phòng\b/giu, replacement: 'Hải Phòng' },
  { pattern: /\bđà\s+nẵng\b/giu, replacement: 'Đà Nẵng' },
  { pattern: /\bhồ\s+chí\s+minh\b/giu, replacement: 'Hồ Chí Minh' },
  { pattern: /\bcần\s+thơ\b/giu, replacement: 'Cần Thơ' },
  { pattern: /\bsao\s+mai\b/giu, replacement: 'Sao Mai' },
  { pattern: /\bhoa\s+nắng\b/giu, replacement: 'Hoa Nắng' },
  { pattern: /\bbình\s+minh\b/giu, replacement: 'Bình Minh' },
  { pattern: /\bhướng\s+dương\b/giu, replacement: 'Hướng Dương' },
  { pattern: /\btuổi\s+thơ\b/giu, replacement: 'Tuổi Thơ' },
  { pattern: /\bánh\s+dương\b/giu, replacement: 'Ánh Dương' },
  { pattern: /\bmầm\s+non\b/giu, replacement: 'Mầm non' },
  { pattern: /\bmẫu\s+giáo\b/giu, replacement: 'Mẫu giáo' },
  { pattern: /\bcao\s+đẳng\s+hàng\s+hải\b/giu, replacement: 'Cao đẳng Hàng hải' },
  { pattern: /\bđại\s+học\s+hàng\s+hải\b/giu, replacement: 'Đại học Hàng hải' },
  { pattern: /\bcao\s+đẳng\b/giu, replacement: 'Cao đẳng' },
  { pattern: /\bđại\s+học\b/giu, replacement: 'Đại học' },
  { pattern: /\bhọc\s+viện\b/giu, replacement: 'Học viện' },
  { pattern: /\bsư\s+phạm\b/giu, replacement: 'Sư phạm' },
  { pattern: /\bquốc\s+tế\b/giu, replacement: 'Quốc tế' },
  { pattern: /\bsong\s+ngữ\b/giu, replacement: 'Song ngữ' }
];

/**
 * Chuẩn hóa khóa so sánh trùng tên trường (bỏ khoảng trắng thừa, bỏ tiền tố "Trường Mầm non", chữ thường).
 *
 * @param {string} rawName
 * @returns {string}
 */
function buildSchoolDuplicateKey(rawName) {
  const clean = String(rawName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (!clean) return '';
  const stripped = clean
    .replace(/^(trường\s+)?(mầm\s+non|mẫu\s+giáo)\s+(tư\s+thục\s+|công\s+lập\s+|quốc\s+tế\s+|song\s+ngữ\s+)?/iu, '')
    .trim();
  return stripped || clean;
}

/**
 * Viết hoa chữ cái đầu của một từ đơn tiếng Việt (giữ nguyên từ viết tắt hợp lệ).
 *
 * @param {string} word
 * @returns {string}
 */
function capitalizeWord(word) {
  if (!word) return '';
  const upper = word.toUpperCase();
  if (ACRONYM_WORDS.has(upper)) return upper;
  const lower = word.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Chuẩn hóa viết hoa đúng ngữ pháp hành chính Tiếng Việt cho tên trường học.
 * Ví dụ: `"Cao đẳng hàng hải việt nam"` -> `"Cao đẳng Hàng hải Việt Nam"`.
 *
 * @param {string} rawName
 * @returns {string}
 */
function normalizeVietnameseSchoolName(rawName) {
  const collapsed = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';

  // Bước 1: Viết hoa chữ đầu câu (kể cả từ đầu tiên ngay sau thẻ ngoặc vuông như [QA-TEST]) & xử lý từ viết tắt
  const rawParts = collapsed.split(' ');
  let capitalizedFirstAlphaWord = false;
  const tokens = rawParts.map((token) => {
    if (/^\[[^\]]+\]$/.test(token)) {
      return token.toUpperCase();
    }
    const cleanAlpha = token.replace(/[()[\],.-]/g, '');
    if (cleanAlpha && ACRONYM_WORDS.has(cleanAlpha.toUpperCase())) {
      capitalizedFirstAlphaWord = true;
      return token.toUpperCase();
    }
    if (!capitalizedFirstAlphaWord && cleanAlpha) {
      capitalizedFirstAlphaWord = true;
      return capitalizeWord(token);
    }
    return token;
  });

  let normalized = tokens.join(' ');

  // Bước 2: Áp dụng quy chuẩn viết hoa cụm danh từ riêng & loại hình cơ sở giáo dục
  for (const rule of PROPER_PHRASE_REPLACEMENTS) {
    normalized = normalized.replace(rule.pattern, rule.replacement);
  }

  // Đảm bảo ký tự đầu tiên luôn viết hoa
  normalized = normalized.charAt(0).toUpperCase() + normalized.slice(1);
  return normalized;
}

/**
 * Rút gọn địa chỉ hiển thị kèm tên trường trùng (lấy tối đa 42 ký tự hoặc 2 thành phần cuối Quận/Tỉnh).
 *
 * @param {string} rawAddress
 * @returns {string}
 */
function summarizeShortAddress(rawAddress) {
  const clean = String(rawAddress || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const parts = clean.split(',').map((p) => p.trim()).filter(Boolean);
  const candidate = parts.length >= 2 ? parts.slice(-2).join(', ') : clean;
  return candidate.length > 44 ? `${candidate.slice(0, 41)}...` : candidate;
}

/**
 * Phát hiện các trường trùng tên trong danh sách và tạo nhãn hiển thị phân biệt kèm Mã trường + Địa chỉ.
 *
 * @param {Array<{ _id?: any, code?: string, name?: string, address?: string, campuses?: Array<{ address?: string }> }>} tenants
 * @returns {Map<string, { hasDuplicateName: boolean, duplicateKey: string, displayName: string }>}
 */
function buildSchoolDisambiguationMap(tenants = []) {
  const counts = new Map();
  for (const t of tenants) {
    const key = buildSchoolDuplicateKey(t?.name);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const map = new Map();
  for (const t of tenants) {
    const idStr = String(t?._id || t?.code || '');
    const key = buildSchoolDuplicateKey(t?.name);
    const hasDuplicateName = Boolean(key && (counts.get(key) || 0) > 1);
    const addr = summarizeShortAddress(t?.address || t?.campuses?.[0]?.address || '');
    const suffixParts = [t?.code, addr].filter(Boolean);
    const displayName = hasDuplicateName && suffixParts.length > 0
      ? `${t.name} (${suffixParts.join(' · ')})`
      : String(t?.name || '');
    map.set(idStr, {
      hasDuplicateName,
      duplicateKey: key,
      displayName
    });
  }
  return map;
}

module.exports = {
  buildSchoolDuplicateKey,
  normalizeVietnameseSchoolName,
  summarizeShortAddress,
  buildSchoolDisambiguationMap
};
