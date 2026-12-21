'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const localSharedPath = path.resolve(__dirname, '../../../shared/passwordPolicy.js');
const dockerSharedPath = path.resolve(__dirname, '../../shared/passwordPolicy.js');

const sharedPolicy = fs.existsSync(localSharedPath)
  ? require(localSharedPath)
  : require(dockerSharedPath);

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '@#$%&*!?';
const ALL_SAFE_CHARS = `${UPPER_CHARS}${LOWER_CHARS}${DIGIT_CHARS}${SYMBOL_CHARS}`;

const pickChar = (pool) => pool[crypto.randomInt(0, pool.length)];

/**
 * Sinh mật khẩu tạm thời ngẫu nhiên bằng CSPRNG (mặc định 12 ký tự, không chứa ký tự dễ nhìn nhầm 0/O, 1/l/I)
 * đảm bảo luôn vượt qua kiểm tra `validatePasswordPolicy` — [P0-6].
 *
 * @param {number} [length=12]
 * @returns {string}
 */
const generateSecureTemporaryPassword = (length = 12) => {
  const targetLen = Math.max(sharedPolicy.MIN_PASSWORD_LENGTH, Math.min(24, Number(length) || 12));
  const chars = [
    pickChar(UPPER_CHARS),
    pickChar(UPPER_CHARS),
    pickChar(LOWER_CHARS),
    pickChar(LOWER_CHARS),
    pickChar(DIGIT_CHARS),
    pickChar(DIGIT_CHARS),
    pickChar(SYMBOL_CHARS)
  ];
  while (chars.length < targetLen) {
    chars.push(pickChar(ALL_SAFE_CHARS));
  }
  // Xáo trộn Fisher-Yates bằng CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
};

module.exports = {
  ...sharedPolicy,
  generateSecureTemporaryPassword
};
