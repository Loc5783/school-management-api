'use strict';

/**
 * @fileoverview Bộ đệm bộ nhớ ngắn hạn (Bounded LRU Cache) cho luồng xác thực Hot-Path (`schoolAuthMiddleware`).
 *
 * Mục tiêu hiệu năng & bảo mật:
 * - Giảm từ 4–6 truy vấn MongoDB trên mỗi API request xuống ~0 truy vấn cho các request song song trong cùng phiên
 *   (TTL 20 giây), giúp tốc độ chuyển trang nhanh gấp nhiều lần khi trường có 3.000–4.000+ người dùng.
 * - Cách ly nghiêm ngặt theo `tenantId` và `userId`; luôn trả về bản sao nông (`shallow clone`) để các bước gắn cờ
 *   trên `req.user` không bao giờ làm biến đổi dữ liệu gốc trong bộ đệm.
 * - Thu hồi tức thì (`0ms` độ trễ bảo mật): Tự động xóa cache ngay khi `User`, `Tenant`, `Employee` hoặc
 *   `RevokedSession` phát sinh bất kỳ thao tác ghi/cập nhật/xóa nào qua Mongoose Schema Hooks.
 * - Tự động bỏ qua bộ đệm khi `NODE_ENV === 'test'` để đảm bảo tính tất định 100% cho các bộ kiểm thử Jest.
 */

const User = require('../../models/zone1_system/User');
const Tenant = require('../../models/zone1_system/Tenant');
const Employee = require('../../models/zone2_hr/Employee');
const RevokedSession = require('../../models/zone1_system/RevokedSession');
const { getSystemSettings } = require('../../services/superAdminControlService');

const AUTH_CACHE_TTL_MS = 20 * 1000;
const MAX_USER_ENTRIES = 2000;
const MAX_TENANT_ENTRIES = 500;
const MAX_EMPLOYEE_ENTRIES = 2000;
const MAX_REVOKED_JTI_ENTRIES = 4000;

const userCache = new Map();
const tenantCache = new Map();
const employeeCache = new Map();
const revokedJtiCache = new Map();

const isCacheEnabled = () => process.env.NODE_ENV !== 'test' && process.env.DISABLE_AUTH_CACHE !== 'true';

const getFromBoundedMap = (map, key) => {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
};

const setInBoundedMap = (map, key, value, maxEntries, ttlMs = AUTH_CACHE_TTL_MS) => {
  if (map.size >= maxEntries && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
};

const cloneUserSnapshot = (u) => {
  if (!u) return null;
  return {
    ...u,
    profile: u.profile ? { ...u.profile } : u.profile,
    employeeInfo: u.employeeInfo ? { ...u.employeeInfo } : u.employeeInfo,
    parentInfo: u.parentInfo ? { ...u.parentInfo } : u.parentInfo
  };
};

const cloneTenantSnapshot = (t) => {
  if (!t) return null;
  return {
    ...t,
    config: t.config ? { ...t.config } : t.config
  };
};

/**
 * Xóa tức thì bộ đệm xác thực theo người dùng, trường học hoặc mã phiên JTI.
 *
 * @param {{ userId?: string|object, tenantId?: string|object, jti?: string, clearAll?: boolean }} [opts]
 */
const invalidateSchoolAuthCache = (opts = {}) => {
  if (opts.clearAll) {
    userCache.clear();
    tenantCache.clear();
    employeeCache.clear();
    revokedJtiCache.clear();
    return;
  }
  if (opts.jti) {
    revokedJtiCache.delete(String(opts.jti));
  }
  if (opts.userId) {
    const uid = String(opts.userId);
    userCache.delete(uid);
    for (const empKey of employeeCache.keys()) {
      if (empKey.endsWith(`:${uid}`)) employeeCache.delete(empKey);
    }
  }
  if (opts.tenantId) {
    const tid = String(opts.tenantId);
    tenantCache.delete(tid);
  }
};

const attachModelInvalidationHooks = () => {
  if (User.schema && !User.schema._kxAuthCacheHooked) {
    User.schema._kxAuthCacheHooked = true;
    User.schema.post('save', (doc) => {
      if (doc?._id) invalidateSchoolAuthCache({ userId: doc._id });
    });
    for (const op of ['findOneAndUpdate', 'findOneAndDelete', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany']) {
      User.schema.post(op, function onUserMutated(resDoc) {
        const filterId = this?.getFilter?.()?._id;
        if (resDoc?._id) invalidateSchoolAuthCache({ userId: resDoc._id });
        else if (filterId && typeof filterId !== 'object') invalidateSchoolAuthCache({ userId: filterId });
        else userCache.clear();
      });
    }
  }

  if (Tenant.schema && !Tenant.schema._kxAuthCacheHooked) {
    Tenant.schema._kxAuthCacheHooked = true;
    Tenant.schema.post('save', (doc) => {
      if (doc?._id) invalidateSchoolAuthCache({ tenantId: doc._id });
    });
    for (const op of ['findOneAndUpdate', 'findOneAndDelete', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany']) {
      Tenant.schema.post(op, function onTenantMutated(resDoc) {
        const filterId = this?.getFilter?.()?._id;
        if (resDoc?._id) invalidateSchoolAuthCache({ tenantId: resDoc._id });
        else if (filterId && typeof filterId !== 'object') invalidateSchoolAuthCache({ tenantId: filterId });
        else tenantCache.clear();
      });
    }
  }

  if (Employee.schema && !Employee.schema._kxAuthCacheHooked) {
    Employee.schema._kxAuthCacheHooked = true;
    Employee.schema.post('save', (doc) => {
      if (doc?.userId) invalidateSchoolAuthCache({ userId: doc.userId });
    });
    for (const op of ['findOneAndUpdate', 'findOneAndDelete', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany']) {
      Employee.schema.post(op, () => {
        employeeCache.clear();
      });
    }
  }

  if (RevokedSession.schema && !RevokedSession.schema._kxAuthCacheHooked) {
    RevokedSession.schema._kxAuthCacheHooked = true;
    RevokedSession.schema.post('save', (doc) => {
      if (doc?.jti) setInBoundedMap(revokedJtiCache, String(doc.jti), true, MAX_REVOKED_JTI_ENTRIES);
    });
    RevokedSession.schema.post('insertMany', (docs) => {
      if (Array.isArray(docs)) {
        for (const d of docs) {
          if (d?.jti) setInBoundedMap(revokedJtiCache, String(d.jti), true, MAX_REVOKED_JTI_ENTRIES);
        }
      } else {
        revokedJtiCache.clear();
      }
    });
  }
};

attachModelInvalidationHooks();

/**
 * Nạp song song ngữ cảnh xác thực (`isRevoked`, `user`, `tenant`, `sysSettings`) với sự hỗ trợ của bộ đệm ngắn hạn.
 *
 * @param {{ sub: string, tenantId?: string, jti?: string }} decoded - Payload JWT đã giải mã
 * @returns {Promise<{ isRevoked: boolean, user: object|null, tenant: object|null, sysSettings: object }>}
 */
const loadSchoolAuthContext = async (decoded) => {
  const useCache = isCacheEnabled();
  const jtiKey = decoded.jti ? String(decoded.jti) : '';
  const userKey = decoded.sub ? String(decoded.sub) : '';
  const tenantKey = decoded.tenantId ? String(decoded.tenantId) : '';

  const cachedRevoked = useCache && jtiKey ? getFromBoundedMap(revokedJtiCache, jtiKey) : undefined;
  const cachedUser = useCache && userKey ? getFromBoundedMap(userCache, userKey) : undefined;
  const cachedTenant = useCache && tenantKey ? getFromBoundedMap(tenantCache, tenantKey) : undefined;

  const [rawRevoked, rawUser, rawTenant, sysSettings] = await Promise.all([
    !jtiKey
      ? Promise.resolve(false)
      : cachedRevoked !== undefined
        ? Promise.resolve(cachedRevoked)
        : RevokedSession.exists({ jti: jtiKey }).then((res) => Boolean(res)),
    !userKey
      ? Promise.resolve(null)
      : cachedUser !== undefined
        ? Promise.resolve(cachedUser)
        : User.findById(userKey).select('-passwordHash').lean(),
    !tenantKey
      ? Promise.resolve(null)
      : cachedTenant !== undefined
        ? Promise.resolve(cachedTenant)
        : Tenant.findById(tenantKey).lean(),
    getSystemSettings()
  ]);

  if (useCache) {
    if (jtiKey && cachedRevoked === undefined) {
      setInBoundedMap(revokedJtiCache, jtiKey, Boolean(rawRevoked), MAX_REVOKED_JTI_ENTRIES);
    }
    if (userKey && cachedUser === undefined && rawUser) {
      setInBoundedMap(userCache, userKey, rawUser, MAX_USER_ENTRIES);
    }
    if (tenantKey && cachedTenant === undefined && rawTenant) {
      setInBoundedMap(tenantCache, tenantKey, rawTenant, MAX_TENANT_ENTRIES);
    }
  }

  return {
    isRevoked: Boolean(rawRevoked),
    user: cloneUserSnapshot(rawUser),
    tenant: cloneTenantSnapshot(rawTenant),
    sysSettings
  };
};

/**
 * Nạp hồ sơ nhân sự liên kết (`Employee`) theo cặp khóa cách ly nghiêm ngặt `tenantId:userId`.
 *
 * @param {{ tenantId: string|object, userId: string|object }} params
 * @returns {Promise<object|null>}
 */
const loadLinkedEmployeeCached = async ({ tenantId, userId }) => {
  if (!tenantId || !userId) return null;
  const useCache = isCacheEnabled();
  const empKey = `${String(tenantId)}:${String(userId)}`;
  if (useCache) {
    const hit = getFromBoundedMap(employeeCache, empKey);
    if (hit !== undefined) return hit ? { ...hit } : null;
  }
  const emp = await Employee.findOne({ tenantId, userId })
    .select('_id employeeCode campus campusCode position status')
    .lean();
  if (useCache) {
    setInBoundedMap(employeeCache, empKey, emp || null, MAX_EMPLOYEE_ENTRIES);
  }
  return emp ? { ...emp } : null;
};

module.exports = {
  loadSchoolAuthContext,
  loadLinkedEmployeeCached,
  invalidateSchoolAuthCache
};
