import sharedAllergenFormatter from '../../../shared/allergenFormatter.js';

export const {
  ALLERGEN_CODES,
  ALLERGEN_GROUP_LABELS_VI,
  ALLERGEN_SHORT_LABELS_VI,
  SEVERITY_LABELS_VI,
  isStandardAllergenCode,
  resolveAllergenGroups,
  formatSingleAllergyDisplay,
  formatStudentAllergyLabels,
  stripAllergenNegationClauses,
  extractDishAllergenCodes,
  inferDishReplacedAllergens,
  describeDishAllergyBadges,
  evaluateDishConflictForStudent
} = sharedAllergenFormatter;

export default sharedAllergenFormatter;
