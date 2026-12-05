/**
 * Hằng số & hàm định dạng dùng chung cho Bảng Điểm Danh 3 Cột (Kanban Mầm non Hoa Nắng).
 * Tách riêng khỏi file React Component để đảm bảo chuẩn Fast Refresh (only-export-components).
 */

export const QUICK_HEALTH_CHIPS = [
  'Sốt nhẹ',
  'Ho/Sổ mũi',
  'Có gửi thuốc',
  'Gia đình đón sớm',
  'Ăn ngoan'
];

const ALLERGEN_LABELS_VI = {
  gluten: 'Gluten',
  crustacean: 'Tôm/Cua',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa',
  peanut: 'Đậu phộng',
  soy: 'Đậu nành',
  sesame: 'Mè/Vừng',
  tree_nut: 'Hạt cây',
  mollusc: 'Hải sản có vỏ'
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
  const list = Array.isArray(student?.allergies) ? student.allergies : [];
  const labels = list
    .map((item) => ALLERGEN_LABELS_VI[item.allergen] || item.allergen)
    .filter(Boolean)
    .slice(0, 3);
  if (labels.length > 0) return labels.join(', ');
  if (student?.hasAllergyAlert) return 'Có lưu ý dị ứng';
  if (student?.hasDietaryAlert) return 'Chế độ ăn riêng';
  return '';
};

