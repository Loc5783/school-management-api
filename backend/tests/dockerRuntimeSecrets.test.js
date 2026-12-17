'use strict';

/**
 * @fileoverview Kiểm thử cơ chế tự sinh và lưu bền vững khóa bảo mật Production trong container Docker
 * (`dockerRuntimeSecrets`), đảm bảo `docker compose up -d --build` không bao giờ bị crash-loop 502
 * khi thiếu `.env` hoặc `.env` còn chuỗi mẫu `replace-with-...`, đồng thời giữ nguyên khóa qua các lần restart.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { applyDockerRuntimeSecretsIfNeeded } = require('../src/config/dockerRuntimeSecrets');
const { assertProductionSecurityConfig } = require('../src/config/productionSecurityGuard');

describe('Docker Production Runtime Secrets Auto-Provisioning', () => {
  let tempDir;
  let secretFilePath;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kindexa-docker-secrets-'));
    secretFilePath = path.join(tempDir, '.kindexa-runtime-secrets.json');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('1. Tự sinh khóa 96 ký tự hex khi chạy trong Docker mà chưa có .env hoặc còn chuỗi mẫu replace-with-...', () => {
    const simulatedEnv = {
      NODE_ENV: 'production',
      RUNNING_IN_DOCKER: 'true',
      JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-chars'
    };

    const firstBoot = applyDockerRuntimeSecretsIfNeeded({
      env: simulatedEnv,
      persistPaths: [secretFilePath],
      silent: true
    });

    expect(firstBoot.appliedKeys).toEqual([
      'JWT_SECRET',
      'HANDOVER_CREDENTIAL_SECRET',
      'PLATFORM_MFA_ENCRYPTION_KEY'
    ]);
    expect(firstBoot.persistedPath).toBe(secretFilePath);
    expect(simulatedEnv.JWT_SECRET).toMatch(/^[0-9a-f]{96}$/);
    expect(() => assertProductionSecurityConfig(simulatedEnv)).not.toThrow();

    // Mô phỏng container khởi động lại: phải nạp lại đúng khóa cũ từ volume để không làm văng phiên đăng nhập
    const secondBootEnv = {
      NODE_ENV: 'production',
      RUNNING_IN_DOCKER: 'true'
    };
    applyDockerRuntimeSecretsIfNeeded({
      env: secondBootEnv,
      persistPaths: [secretFilePath],
      silent: true
    });

    expect(secondBootEnv.JWT_SECRET).toBe(simulatedEnv.JWT_SECRET);
    expect(secondBootEnv.HANDOVER_CREDENTIAL_SECRET).toBe(simulatedEnv.HANDOVER_CREDENTIAL_SECRET);
    expect(secondBootEnv.PLATFORM_MFA_ENCRYPTION_KEY).toBe(simulatedEnv.PLATFORM_MFA_ENCRYPTION_KEY);
  });

  test('2. Tôn trọng tuyệt đối khóa bí mật mạnh do quản trị viên cấu hình tường minh trong .env', () => {
    const customJwt = 'custom_admin_configured_production_jwt_secret_key_at_least_48_chars';
    const customHandover = 'custom_admin_configured_handover_secret_key_at_least_48_chars';
    const customMfa = 'custom_admin_configured_platform_mfa_secret_key_48_chars_ok';

    const simulatedEnv = {
      NODE_ENV: 'production',
      RUNNING_IN_DOCKER: 'true',
      JWT_SECRET: customJwt,
      HANDOVER_CREDENTIAL_SECRET: customHandover,
      PLATFORM_MFA_ENCRYPTION_KEY: customMfa
    };

    const result = applyDockerRuntimeSecretsIfNeeded({
      env: simulatedEnv,
      persistPaths: [secretFilePath],
      silent: true
    });

    expect(result.appliedKeys).toEqual([]);
    expect(simulatedEnv.JWT_SECRET).toBe(customJwt);
    expect(fs.existsSync(secretFilePath)).toBe(false);
  });
});
