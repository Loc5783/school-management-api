import sharedPasswordPolicy from '../../../shared/passwordPolicy.js';

export const {
  MIN_PASSWORD_LENGTH,
  MIN_SUPERADMIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  validatePasswordPolicy
} = sharedPasswordPolicy;

export default sharedPasswordPolicy;
