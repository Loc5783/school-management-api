'use strict';

/**
 * @fileoverview Chốt chặn Kiểm định Cấu hình Bảo mật Môi trường Production (`productionSecurityGuard`).
 *
 * Mục đích nghiệp vụ & an toàn hệ thống:
 * - Ngăn chặn rủi ro triển khai máy chủ Production với các khóa ký JWT hoặc khóa mã hóa mẫu công khai
 *   từ tệp `.env.example` (ví dụ `replace-with-a-long-random-secret-at-least-32-chars` dài > 32 ký tự).
 * - Đảm bảo các dịch vụ mã hóa AES-256-GCM (2FA SuperAdmin, SMTP App Password, Phiếu bàn giao tài khoản)
 *   không bao giờ âm thầm rơi về chuỗi khóa cứng (hardcoded fallback) trên môi trường Production thật.
 * - Cảnh báo rõ ràng nếu Production vẫn để mật khẩu Admin mặc định yếu (`123456`) hoặc tắt Replica Set.
 */

const KNOWN_INSECURE_SECRET_PATTERNS = [
  /^replace-with-/i,
  /^changeme/i,
  /^your-secret/i,
  /^example-/i,
  /^default_superadmin_totp_encryption_key/i,
  /^hoanang-school-handover-slip-secret-key/i,
  /^hoanang-platform-superadmin-2fa-fallback-key/i,
  /^kindexa-platform-system-email-aes-key/i
];

const MIN_SECRET_LENGTH = 32;

/**
 * Kiểm tra hệ thống có đang vận hành ở chế độ Production nghiêm ngặt hay không.
 * NOTE: Trong môi trường Jest (`NODE_ENV=test` / `JEST_WORKER_ID`), chế độ này mặc định tắt
 * trừ khi bài kiểm thử chủ động bật để xác minh chốt chặn Production.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env] - Đối tượng biến môi trường cần kiểm tra
 * @returns {boolean} `true` nếu đang ở Production và không bật cờ bỏ qua kiểm định
 */
const isStrictProductionMode = (env = process.env) => {
  if (!env || env.NODE_ENV !== 'production') {
    return false;
  }
  if (env.ALLOW_INSECURE_PRODUCTION_DEFAULTS === 'true') {
    return false;
  }
  return true;
};

/**
 * Kiểm tra một chuỗi khóa bí mật có phải giá trị mẫu công khai hoặc quá ngắn hay không.
 *
 * @param {string | undefined} rawSecret - Giá trị khóa bí mật đọc từ biến môi trường
 * @returns {{ isValid: boolean, reason: string }} Kết quả kiểm định và lý do tiếng Việt nếu không đạt
 */
const evaluateSecretStrength = (rawSecret) => {
  const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';
  if (!secret) {
    return {
      isValid: false,
      reason: 'chưa được thiết lập (đang để trống)'
    };
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      isValid: false,
      reason: `quá ngắn (${secret.length} ký tự, yêu cầu tối thiểu ${MIN_SECRET_LENGTH} ký tự)`
    };
  }
  const matchedPattern = KNOWN_INSECURE_SECRET_PATTERNS.find((pattern) => pattern.test(secret));
  if (matchedPattern) {
    return {
      isValid: false,
      reason: 'đang sử dụng giá trị mẫu công khai trong .env.example'
    };
  }
  return { isValid: true, reason: '' };
};

/**
 * Trích xuất khóa mã hóa an toàn theo danh sách biến môi trường ưu tiên.
 * - Trên Production nghiêm ngặt: Bắt buộc có ít nhất 1 biến môi trường hợp lệ (>= 32 ký tự và không phải chuỗi mẫu).
 * - Trên Development / Test: Cho phép rơi về `devFallbackKey` để chạy thử nghiệm thuận tiện.
 *
 * @param {Object} options - Cấu hình trích xuất khóa
 * @param {string[]} options.envKeys - Danh sách tên biến môi trường theo thứ tự ưu tiên
 * @param {string} options.devFallbackKey - Khóa dự phòng chỉ dùng cho môi trường dev/test
 * @param {string} options.purposeLabel - Tên nghiệp vụ dùng khóa (để báo lỗi rõ nghĩa)
 * @param {NodeJS.ProcessEnv} [options.env=process.env] - Nguồn biến môi trường
 * @returns {string} Chuỗi khóa bí mật hợp lệ (>= 32 ký tự)
 */
const resolveRequiredSecretKey = ({
  envKeys = [],
  devFallbackKey,
  purposeLabel = 'Bảo mật hệ thống',
  env = process.env
}) => {
  // Bước 1: Quét theo thứ tự ưu tiên các biến môi trường được khai báo
  for (const keyName of envKeys) {
    const candidate = env[keyName];
    const check = evaluateSecretStrength(candidate);
    if (check.isValid) {
      return String(candidate).trim();
    }
  }

  // Bước 2: Nếu đang ở Production nghiêm ngặt -> Tuyệt đối chặn không dùng khóa fallback cứng trong code
  if (isStrictProductionMode(env)) {
    const keyListLabel = envKeys.join(' hoặc ');
    throw new Error(
      `[Chốt Bảo mật Production] Thiếu khóa hợp lệ cho "${purposeLabel}". ` +
      `Vui lòng cấu hình ${keyListLabel} trong backend/.env (>= 32 ký tự ngẫu nhiên, không dùng chuỗi mẫu).`
    );
  }

  // Bước 3: Môi trường Dev/Test -> Cho phép dùng giá trị dev hoặc mở rộng đủ 32 ký tự
  for (const keyName of envKeys) {
    const raw = typeof env[keyName] === 'string' ? env[keyName].trim() : '';
    if (raw.length >= MIN_SECRET_LENGTH) {
      return raw;
    }
  }
  return devFallbackKey;
};

/**
 * Kiểm định tổng thể cấu hình bảo mật trước khi khởi chạy HTTP Server hoặc Docker Bootstrap.
 * Ném ngoại lệ để dừng khởi động ngay nếu phát hiện lỗ hổng cấu hình cấp P0 trên Production.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env] - Nguồn biến môi trường
 * @returns {{ strictMode: boolean, warnings: string[] }} Danh sách cảnh báo phi chặn (nếu có)
 */
const assertProductionSecurityConfig = (env = process.env) => {
  const warnings = [];
  const strictMode = isStrictProductionMode(env);

  // Bước 1: Kiểm định bắt buộc đối với JWT_SECRET trên Production
  const jwtCheck = evaluateSecretStrength(env.JWT_SECRET);
  if (strictMode && !jwtCheck.isValid) {
    throw new Error(
      `[Chốt Bảo mật Production] Biến môi trường JWT_SECRET ${jwtCheck.reason}. ` +
      'Hãy tạo khóa ngẫu nhiên bằng lệnh: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))" ' +
      'và điền vào backend/.env trước khi khởi chạy Production.'
    );
  }

  if (!strictMode) {
    return { strictMode, warnings };
  }

  // Bước 2: Cảnh báo vận hành nếu bật chế độ MongoDB Standalone trên Production (mất rollback Transaction)
  if (env.ALLOW_STANDALONE_MONGODB === 'true') {
    const msg =
      '⚠️ [Cảnh báo Production] ALLOW_STANDALONE_MONGODB=true làm vô hiệu hóa rollback ACID Transaction đa bảng. ' +
      'Khuyến nghị đặt ALLOW_STANDALONE_MONGODB=false và dùng MongoDB Replica Set (rs0).';
    warnings.push(msg);
    console.warn(msg);
  }

  // Bước 3: Cảnh báo nếu mật khẩu khởi tạo SuperAdmin vẫn để mặc định '123456'
  if (env.AUTO_CREATE_DEFAULT_ADMIN !== 'false' && (!env.DEFAULT_ADMIN_PASSWORD || env.DEFAULT_ADMIN_PASSWORD === '123456')) {
    const msg =
      '⚠️ [Cảnh báo Production] DEFAULT_ADMIN_PASSWORD đang ở giá trị mặc định. ' +
      'Hãy đổi mật khẩu tài khoản Quản trị Tổng ngay sau khi đăng nhập và bật xác thực 2 lớp (2FA).';
    warnings.push(msg);
    console.warn(msg);
  }

  return { strictMode, warnings };
};

module.exports = {
  MIN_SECRET_LENGTH,
  isStrictProductionMode,
  evaluateSecretStrength,
  resolveRequiredSecretKey,
  assertProductionSecurityConfig
};
