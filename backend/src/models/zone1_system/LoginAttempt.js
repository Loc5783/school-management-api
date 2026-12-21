'use strict';

const mongoose = require('mongoose');

/**
 * Theo dõi số lần đăng nhập sai liên tiếp theo định danh tài khoản để tạm khóa chống dò mật khẩu — [P0-6].
 * Tự động dọn sạch bản ghi hết hạn bằng MongoDB TTL Index.
 */
const LoginAttemptSchema = new mongoose.Schema(
  {
    identifierKey: { type: String, required: true, unique: true, index: true },
    failedCount: { type: Number, default: 0 },
    lastFailedAt: { type: Date, default: null },
    lockedUntil: { type: Date, default: null },
    lastIp: { type: String, default: '' },
    expiresAt: { type: Date, required: true }
  },
  { timestamps: true, collection: 'login_attempt_shields' }
);

LoginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('LoginAttempt', LoginAttemptSchema);
