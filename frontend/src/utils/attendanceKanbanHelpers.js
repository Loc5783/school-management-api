/**
 * Hằng số & hàm định dạng dùng chung cho Bảng Điểm Danh 3 Cột (Kanban Mầm non Hoa Nắng).
 * Tách riêng khỏi file React Component để đảm bảo chuẩn Fast Refresh (only-export-components).
 */

import sharedChildNameFormatter from '../../../shared/childNameFormatter.js';
import {
  hasRealDietaryRestriction
} from './healthDeclarationNormalizer';
import {
  formatStudentAllergyLabels
} from './allergenFormatter';

export const { formatChildLabel } = sharedChildNameFormatter;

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
  const labels = formatStudentAllergyLabels(student).slice(0, 4);
  if (labels.length > 0) return labels.join(', ');
  if (!hasExplicitArray && student?.hasAllergyAlert) return 'Có lưu ý dị ứng';
  if (hasRealDietaryRestriction(student) || (!hasExplicitArray && student?.hasDietaryAlert)) {
    return 'Chế độ ăn riêng';
  }
  return '';
};

