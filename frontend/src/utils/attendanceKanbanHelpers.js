/**
 * Hằng số & hàm định dạng dùng chung cho Bảng Điểm Danh 3 Cột (Kanban Mầm non Hoa Nắng).
 * Tách riêng khỏi file React Component để đảm bảo chuẩn Fast Refresh (only-export-components).
 */

import {
  getEffectiveStudentAllergies,
  hasRealDietaryRestriction,
  isNegativeHealthValue
} from './healthDeclarationNormalizer';

export const QUICK_HEALTH_CHIPS = [
  'Sốt nhẹ',
  'Ho/Sổ mũi',
  'Có gửi thuốc',
  'Gia đình đón sớm',
  'Ăn ngoan'
];

/**
 * Bộ chip gắn nhanh ghi chú sức khỏe đầu ngày & lý do đi muộn (GV-10).
 * Tách tại helper để tuân thủ chuẩn Fast Refresh (only-export-components).
 */
export const MORNING_AND_LATE_NOTE_CHIPS = Array.from(
  new Set([
    'Bình thường',
    'Hơi sổ mũi',
    'Nhờ cô theo dõi ăn/ngủ',
    'Đón muộn / Đi tiêm về muộn',
    'Kẹt xe / Gia đình báo muộn',
    ...QUICK_HEALTH_CHIPS
  ])
);

const ALLERGEN_LABELS_VI = {
  gluten: 'Gluten',
  crustacean: 'Tôm, cua (Giáp xác)',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa',
  peanut: 'Đậu phộng',
  soy: 'Đậu nành',
  sesame: 'Mè/Vừng',
  tree_nut: 'Hạt cây',
  mollusc: 'Hải sản có vỏ'
};

const ALLERGEN_GROUP_ALIASES = {
  gluten: ['gluten', 'lúa mì', 'bột mì', 'wheat'],
  crustacean: ['crustacean', 'giáp xác', 'tôm', 'cua', 'ghẹ', 'tép', 'shrimp', 'prawn', 'crab', 'tôm/cua', 'tôm, cua'],
  fish: ['fish', 'cá', 'cá hồi', 'cá quả', 'cá lóc'],
  egg: ['egg', 'trứng'],
  milk: ['milk', 'sữa', 'sữa bò', 'lactose'],
  peanut: ['peanut', 'đậu phộng', 'lạc'],
  soy: ['soy', 'đậu nành'],
  sesame: ['sesame', 'mè', 'vừng'],
  tree_nut: ['tree_nut', 'hạt cây', 'hạnh nhân', 'hạt điều', 'óc chó'],
  mollusc: ['mollusc', 'nhuyễn thể', 'hải sản có vỏ', 'nghêu', 'ngao', 'sò', 'ốc', 'mực']
};

const resolveAllergenDisplayLabel = (item) => {
  const raw = typeof item === 'string' ? item : item?.allergen;
  const rawNote = typeof item === 'object' ? String(item?.note || '').trim() : '';
  const note = isNegativeHealthValue(rawNote) ? '' : rawNote;
  const cleaned = String(raw || '').trim();
  if (!cleaned || isNegativeHealthValue(cleaned)) return note;

  const lower = cleaned.toLowerCase();
  if (lower === 'khác' || lower === 'other') {
    return note || 'Dị ứng khác';
  }
  if (ALLERGEN_LABELS_VI[lower]) {
    return ALLERGEN_LABELS_VI[lower];
  }
  for (const [groupKey, aliases] of Object.entries(ALLERGEN_GROUP_ALIASES)) {
    if (aliases.some((alias) => lower === alias || lower.includes(alias))) {
      return ALLERGEN_LABELS_VI[groupKey];
    }
  }
  return cleaned;
};

export const formatClockHHhMM = (value) => {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(dt);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hh}h${mm}`;
};

export const formatClockInputHHMM = (value) => {
  if (!value) return '07:45';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '07:45';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(dt);
};

export const summarizeAllergies = (student) => {
  const hasExplicitArray = Array.isArray(student?.allergies);
  const cleanList = getEffectiveStudentAllergies(student);
  const uniqueLabels = [...new Set(cleanList.map(resolveAllergenDisplayLabel).filter(Boolean))];
  const labels = uniqueLabels.slice(0, 3);
  if (labels.length > 0) return labels.join(', ');
  if (!hasExplicitArray && student?.hasAllergyAlert) return 'Có lưu ý dị ứng';
  if (hasRealDietaryRestriction(student) || (!hasExplicitArray && student?.hasDietaryAlert)) {
    return 'Chế độ ăn riêng';
  }
  return '';
};

