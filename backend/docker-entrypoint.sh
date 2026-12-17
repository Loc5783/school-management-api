#!/bin/sh
set -e

# Tạo thư mục lưu trữ an toàn (không dừng container nếu volume gắn từ host đang thuộc quyền root)
mkdir -p /app/uploads/credentials /app/uploads/hr-media 2>/dev/null || true

if [ "${RUN_DB_BOOTSTRAP:-true}" = "true" ]; then
  echo "🔄 [Entrypoint] Đang kiểm tra kết nối MongoDB, Multi-Tenant Indexes và dữ liệu khởi tạo..."
  node src/scripts/dockerBootstrapDb.js
  export DOCKER_BOOTSTRAP_COMPLETED="true"
fi

exec "$@"
