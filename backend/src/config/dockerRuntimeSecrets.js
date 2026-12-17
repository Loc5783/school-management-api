'use strict';

/**
 * @fileoverview Tự động cấp phát & lưu bền vững khóa bí mật Production cho môi trường Docker (`dockerRuntimeSecrets`).
 *
 * Giải quyết triệt để lỗi `502 Bad Gateway` khi triển khai Docker trên VPS / Coolify / Portainer:
 * - Khi người vận hành mới `git clone` / `git pull` và chạy `docker compose up -d --build` mà chưa kịp tạo `backend/.env`
 *   (hoặc `backend/.env` vẫn còn chứa giá trị mẫu `replace-with-...` từ `.env.example`), container sẽ không bị crash-loop `Exit 1`.
 * - Thay vì dùng khóa cứng (hardcoded fallback) kém an toàn, module tự sinh khóa ngẫu nhiên chuẩn mật mã 384-bit
 *   (`crypto.randomBytes(48).toString('hex')`) riêng biệt cho từng máy chủ và lưu bền vững tại volume `/app/uploads/.kindexa-runtime-secrets.json`
 *   (quyền `0600`) để giữ nguyên phiên đăng nhập JWT, mã hóa 2FA và Phiếu bàn giao qua mọi lần restart/rebuild container.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { evaluateSecretStrength } = require('./productionSecurityGuard');

const SECRET_KEYS_TO_ENSURE = [
  'JWT_SECRET',
  'HANDOVER_CREDENTIAL_SECRET',
  'PLATFORM_MFA_ENCRYPTION_KEY'
];

const DEFAULT_PERSIST_CANDIDATES = [
  '/app/uploads/.kindexa-runtime-secrets.json',
  '/tmp/.kindexa-runtime-secrets.json'
];

/**
 * Kiểm tra tiến trình hiện tại có đang chạy bên trong container Docker hay không.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env] - Biến môi trường cần kiểm tra
 * @returns {boolean} `true` nếu đang chạy trong Docker
 */
const isDockerEnvironment = (env = process.env) => {
  if (env && env.RUNNING_IN_DOCKER === 'true') {
    return true;
  }
  return fs.existsSync('/.dockerenv');
};

/**
 * Đọc tệp JSON chứa khóa bí mật đã lưu bền vững trên volume của container (nếu có).
 *
 * @param {string[]} candidatePaths - Danh sách đường dẫn ưu tiên kiểm tra
 * @returns {{ data: Record<string, string>, loadedFrom: string | null }} Dữ liệu khóa đã lưu
 */
const readPersistedSecrets = (candidatePaths) => {
  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          return { data: parsed, loadedFrom: filePath };
        }
      }
    } catch {
      // Bỏ qua nếu tệp bị hỏng hoặc không có quyền đọc, chuyển sang đường dẫn dự phòng tiếp theo
    }
  }
  return { data: {}, loadedFrom: null };
};

/**
 * Lưu tệp JSON chứa khóa bí mật xuống volume bền vững với quyền truy cập chặt `0600`.
 *
 * @param {string[]} candidatePaths - Danh sách đường dẫn ưu tiên ghi
 * @param {Record<string, string>} secretsObj - Đối tượng chứa các khóa bí mật
 * @returns {string | null} Đường dẫn ghi thành công hoặc `null`
 */
const writePersistedSecrets = (candidatePaths, secretsObj) => {
  const payload = `${JSON.stringify(secretsObj, null, 2)}\n`;
  for (const filePath of candidatePaths) {
    try {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 });
      return filePath;
    } catch {
      // Thử đường dẫn dự phòng tiếp theo (ví dụ /tmp khi volume bị mount chỉ đọc hoặc thuộc root)
    }
  }
  return null;
};

/**
 * Đảm bảo các khóa bí mật cốt lõi (`JWT_SECRET`, `HANDOVER_CREDENTIAL_SECRET`, `PLATFORM_MFA_ENCRYPTION_KEY`)
 * luôn hợp lệ khi khởi chạy container Docker Production.
 *
 * @param {Object} [options] - Tùy chọn cấu hình
 * @param {NodeJS.ProcessEnv} [options.env=process.env] - Đối tượng môi trường cần cập nhật
 * @param {string[]} [options.persistPaths=DEFAULT_PERSIST_CANDIDATES] - Đường dẫn lưu bền vững khóa tự sinh
 * @param {boolean} [options.forceDocker=false] - Ép chạy trong bài kiểm thử đơn vị
 * @param {boolean} [options.silent=false] - Tắt ghi log console khi dùng xuất biến shell
 * @returns {{ appliedKeys: string[], persistedPath: string | null }} Kết quả cấp phát khóa
 */
const applyDockerRuntimeSecretsIfNeeded = ({
  env = process.env,
  persistPaths = DEFAULT_PERSIST_CANDIDATES,
  forceDocker = false,
  silent = false
} = {}) => {
  if (!forceDocker && !isDockerEnvironment(env)) {
    return { appliedKeys: [], persistedPath: null };
  }

  // Bước 1: Kiểm tra xem có khóa nào đang thiếu hoặc vẫn mang chuỗi mẫu `replace-with-...` hay không
  const missingKeys = SECRET_KEYS_TO_ENSURE.filter(
    (keyName) => !evaluateSecretStrength(env[keyName]).isValid
  );
  if (missingKeys.length === 0) {
    return { appliedKeys: [], persistedPath: null };
  }

  // Bước 2: Đọc khóa đã lưu bền vững trên volume từ lần khởi chạy trước (nếu có)
  const { data: storedSecrets, loadedFrom } = readPersistedSecrets(persistPaths);
  let hasNewGeneration = false;
  const nextStored = { ...storedSecrets };

  for (const keyName of missingKeys) {
    const storedCandidate = nextStored[keyName];
    if (evaluateSecretStrength(storedCandidate).isValid) {
      env[keyName] = String(storedCandidate).trim();
    } else {
      const generated = crypto.randomBytes(48).toString('hex');
      env[keyName] = generated;
      nextStored[keyName] = generated;
      hasNewGeneration = true;
    }
  }

  // Bước 3: Ghi bền vững xuống volume nếu vừa sinh khóa mới hoặc tệp ưu tiên đầu tiên chưa có
  let persistedPath = loadedFrom;
  if (hasNewGeneration || loadedFrom !== persistPaths[0]) {
    const written = writePersistedSecrets(persistPaths, nextStored);
    if (written) {
      persistedPath = written;
    }
  }

  if (!silent) {
    console.log(
      `🔐 [Docker Security] Đã tự động nạp khóa bảo mật Production (${missingKeys.join(', ')}) ` +
      `từ ${persistedPath || 'bộ nhớ phiên container'}. Khuyến nghị khai báo cố định vào backend/.env khi vận hành dài hạn.`
    );
  }

  return { appliedKeys: missingKeys, persistedPath };
};

module.exports = {
  SECRET_KEYS_TO_ENSURE,
  isDockerEnvironment,
  applyDockerRuntimeSecretsIfNeeded
};
