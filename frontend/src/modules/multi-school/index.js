/**
 * @fileoverview Public Facade (Cổng giao tiếp duy nhất) của Module Quản trị Đa trường (`frontend/src/modules/multi-school`).
 */
import './styles/quickModals.css';

export { default as QuickCampusModal } from './components/QuickCampusModal';
export { default as QuickCreateSchoolModal } from './components/QuickCreateSchoolModal';
export {
  useCreateSchoolDraft,
  hasUnsavedCreateSchoolDraft
} from './hooks/useCreateSchoolDraft';
export {
  DEFAULT_CAMPUS_STABLE_CONFIG,
  QUICK_SCHOOL_PACKAGE_PRESETS,
  suggestCampusCodeFromName,
  resolveActiveQuickPresetId
} from './utils/campusQuickUtils';
