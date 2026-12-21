/**
 * Cầu nối ES Module tái xuất trực tiếp từ nguồn chuẩn hóa duy nhất `shared/healthDeclarationNormalizer.js`
 * để Frontend (Vite / React) và Backend dùng chung 100% một bộ quy tắc xử lý Dị ứng, Bệnh lý & Chế độ ăn.
 */
import sharedNormalizer from '../../../shared/healthDeclarationNormalizer.js';

export const {
  HEALTH_DECLARATION_STATUS,
  stripVietnameseDiacritics,
  cleanDeclarationString,
  isNegativeHealthValue,
  isAmbiguousHealthValue,
  splitTopLevelHealthItems,
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration,
  normalizeDietaryDeclaration,
  getEffectiveStudentAllergies,
  getEffectiveStudentDisease,
  hasRealAllergy,
  hasRealMedicalCondition,
  hasRealDietaryRestriction,
  resolveStudentHealthStatuses
} = sharedNormalizer;

export default sharedNormalizer;
