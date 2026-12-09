#!/usr/bin/env bash
# ==============================================================================
# Kindexa — Kịch bản Sao lưu Tự động Cơ sở dữ liệu MongoDB (Linux / Cron)
#
# Cách cài cron chạy lúc 02:00 sáng mỗi ngày trên server (VD: chaosin3d.io.vn):
#   crontab -e
#   0 2 * * * MONGODB_URI="mongodb://127.0.0.1:27017/school_management" /path/to/backend/scripts/backup-mongodb.sh >> /var/log/kindexa-backup.log 2>&1
# ==============================================================================
set -euo pipefail

MONGODB_URI="${MONGODB_URI:-mongodb://127.0.0.1:27017/school_management}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/kindexa-mongodb}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y-%m-%d_%H-%M-%S)"
ARCHIVE_PATH="${BACKUP_DIR}/kindexa_${TIMESTAMP}.archive.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Bắt đầu sao lưu MongoDB -> ${ARCHIVE_PATH}"
mongodump --uri="${MONGODB_URI}" --archive="${ARCHIVE_PATH}" --gzip

if [[ ! -s "${ARCHIVE_PATH}" ]]; then
  echo "[$(date -Iseconds)] LỖI: File sao lưu rỗng hoặc không được tạo!" >&2
  exit 1
fi

SIZE_HR="$(du -h "${ARCHIVE_PATH}" | cut -f1)"
echo "[$(date -Iseconds)] Sao lưu thành công (${SIZE_HR}). Đang dọn các bản cũ hơn ${RETENTION_DAYS} ngày..."
find "${BACKUP_DIR}" -type f -name "kindexa_*.archive.gz" -mtime "+${RETENTION_DAYS}" -delete
echo "[$(date -Iseconds)] Hoàn tất sao lưu Kindexa."

