/**
 * @fileoverview Hàm gọi API Thông báo có cơ chế gộp truy vấn đồng thời (in-flight + TTL ngắn 2.5 giây — `BUG-22`).
 * Ngăn `AppShell` và trang con (`ParentPortal`, `StaffOperationalWorkspace`) bắn trùng 2 request `/api/notifications`
 * trong cùng một lượt chuyển trang mà vẫn cập nhật tức thì khi người dùng đánh dấu đã đọc.
 */

import api from './axiosConfig';

const DEDUP_TTL_MS = 2500;
const cacheByKey = new Map();

export const invalidateNotificationsDedupCache = () => {
  cacheByKey.clear();
};

/**
 * Tải danh sách thông báo của tài khoản đang đăng nhập kèm tổng số thông báo chưa đọc (`res.data.unread`).
 *
 * @param {{ limit?: number, page?: number }} [params]
 * @param {{ force?: boolean, signal?: AbortSignal }} [options]
 * @returns {Promise<import('axios').AxiosResponse>}
 */
export const getNotificationsDeduped = (params = { limit: 10 }, options = {}) => {
  if (options.signal) {
    return api.get('/notifications', { params, signal: options.signal });
  }
  const tokenHint = (typeof localStorage !== 'undefined' && localStorage.getItem('token'))
    ? localStorage.getItem('token').slice(-16)
    : 'anon';
  const key = `${tokenHint}::${params.page || 1}::${params.limit || 10}`;
  const now = Date.now();
  const hit = cacheByKey.get(key);

  if (!options.force && hit && (hit.inFlight || now - hit.at < DEDUP_TTL_MS)) {
    return hit.promise;
  }

  const reqPromise = api
    .get('/notifications', { params })
    .then((res) => {
      cacheByKey.set(key, { promise: Promise.resolve(res), at: Date.now(), inFlight: false });
      return res;
    })
    .catch((err) => {
      cacheByKey.delete(key);
      throw err;
    });

  cacheByKey.set(key, { promise: reqPromise, at: now, inFlight: true });
  return reqPromise;
};
