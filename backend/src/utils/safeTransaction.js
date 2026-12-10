'use strict';

/**
 * @fileoverview Tiện ích điều phối giao dịch MongoDB an toàn đa môi trường (`safeTransaction.js`).
 *
 * Quy tắc hoạt động:
 * - Trên MongoDB Replica Set / Sharded Cluster (`mongos`): Khởi tạo `ClientSession`, chạy `session.withTransaction(...)`
 *   chuẩn ACID và luôn đóng `session.endSession()` trong khối `finally`.
 * - Trên MongoDB Standalone (môi trường máy cá nhân / container đơn lẻ chưa bật Replica Set):
 *   + Nếu `ALLOW_STANDALONE_MONGODB === 'false'`, từ chối rõ ràng với mã `503`.
 *   + Mặc định cho phép chạy fallback truyền `session = null` vào callback để Mongoose không gắn `txnNumber`
 *     (tránh lỗi `MongoServerError code 20: Transaction numbers are only allowed on a replica set member or mongos`).
 */

const mongoose = require('mongoose');

/**
 * Kiểm tra nhanh kết nối hiện tại có hỗ trợ MongoDB Multi-Document Transaction hay không.
 * Ưu tiên đọc mô tả topology sẵn có trên driver để tránh tốn thêm 1 vòng mạng mỗi giao dịch,
 * và bọc `try/catch` phòng trường hợp tài khoản DB bị giới hạn quyền `admin().command`.
 *
 * @returns {Promise<boolean>}
 */
const supportsTransactions = async () => {
  try {
    const topoDesc = mongoose.connection?.client?.topology?.description;
    const topoType = topoDesc?.type;
    if (topoType === 'ReplicaSetWithPrimary' || topoType === 'Sharded' || topoType === 'LoadBalanced') {
      return true;
    }
    if (topoType === 'Single' && topoDesc?.servers) {
      const firstServer = topoDesc.servers.values().next().value;
      if (firstServer && (firstServer.type === 'RSPrimary' || Boolean(firstServer.setName))) {
        return true;
      }
      return false;
    }
    if (topoType) {
      return false;
    }
    if (!mongoose.connection?.db) return false;
    const topology = await mongoose.connection.db.admin().command({ hello: 1 });
    return Boolean(topology?.setName || topology?.msg === 'isdbgrid');
  } catch {
    return false;
  }
};

const MAX_TRANSIENT_TX_RETRIES = 3;
const TRANSIENT_MONGO_ERROR_CODES = new Set([112, 24, 251]); // WriteConflict, LockTimeout, NoSuchTransaction

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isTransientTransactionError = (err) => {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function') {
    if (err.hasErrorLabel('TransientTransactionError') || err.hasErrorLabel('UnknownTransactionCommitResult')) {
      return true;
    }
  }
  if (Array.isArray(err.errorLabels)) {
    if (
      err.errorLabels.includes('TransientTransactionError') ||
      err.errorLabels.includes('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  return TRANSIENT_MONGO_ERROR_CODES.has(Number(err.code));
};

/**
 * Thực thi hàm nghiệp vụ trong MongoDB Transaction (hoặc chế độ fallback an toàn khi chạy Standalone).
 * Tự động thử lại (tối đa 3 lần với độ trễ tăng dần có jitter) khi xảy ra xung đột ghi tạm thời
 * (`WriteConflict` / `TransientTransactionError`) lúc nhiều trường thao tác đồng thời.
 *
 * @template T
 * @param {(session: import('mongoose').ClientSession | null) => Promise<T>} operation
 * @param {string} [strictMessage='MongoDB phải chạy Replica Set để thực hiện giao dịch an toàn']
 * @returns {Promise<T>}
 */
const runSafeTransaction = async (
  operation,
  strictMessage = 'MongoDB phải chạy Replica Set để thực hiện giao dịch an toàn'
) => {
  const isReplicaOrMongos = await supportsTransactions();

  if (!isReplicaOrMongos) {
    if (process.env.ALLOW_STANDALONE_MONGODB === 'false') {
      const error = new Error(strictMessage);
      error.statusCode = 503;
      error.status = 503;
      throw error;
    }
    return operation(null);
  }

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_TRANSIENT_TX_RETRIES; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await operation(session);
      });
      return result;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_TRANSIENT_TX_RETRIES && isTransientTransactionError(err)) {
        const delayMs = 80 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 70);
        await sleep(delayMs);
        continue;
      }
      throw err;
    } finally {
      await session.endSession().catch(() => {});
    }
  }

  throw lastError;
};

module.exports = {
  supportsTransactions,
  runSafeTransaction
};
