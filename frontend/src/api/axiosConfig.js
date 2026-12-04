import axios from 'axios';
import { clearAuthSession } from '../utils/storage';
import { syncStoredTenantModules } from '../utils/tenantModules';
import { beginTrackedActionNetworkCall } from '../utils/actionProgressGuard';

let lastTenantSyncAt = 0;
let isRedirectingAuth = false;

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || (typeof window !== 'undefined' ? '/api' : 'http://127.0.0.1:5001/api'),
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' }
});

// Interceptor Request: tự động gắn token phù hợp và kích hoạt hiệu ứng tiến trình + chống bấm đúp cho nút hành động
api.interceptors.request.use((config) => {
  config._hnFinishActionProgress = beginTrackedActionNetworkCall({
    url: config.url,
    method: config.method
  });
  const reqUrl = String(config.url || '');
  const isMultiSchoolApi = reqUrl.startsWith('/multi-school') && !reqUrl.includes('/multi-school/login');
  const token = isMultiSchoolApi
    ? (localStorage.getItem('superadmin_token') || localStorage.getItem('token'))
    : localStorage.getItem('token');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

// Interceptor Response: giải mã lỗi Blob tải file, chuẩn hóa lỗi mạng/413/429 tiếng Việt và xử lý hết hạn phiên 401 thông minh
api.interceptors.response.use(
  (response) => {
    response.config?._hnFinishActionProgress?.();
    return response;
  },
  async (error) => {
    error.config?._hnFinishActionProgress?.();
    // 0. Nếu request chủ động bị hủy bởi AbortController khi đổi trang/bộ lọc -> trả về nguyên trạng, không biến thành lỗi mất mạng giả
    if (axios.isCancel(error) || error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError') {
      return Promise.reject(error);
    }
    const reqUrl = String(error.config?.url || '');

    // 1. Nếu gọi API tải tệp (responseType: 'blob') mà bị lỗi 4xx/5xx, giải mã Blob sang JSON để hiển thị đúng thông báo tiếng Việt
    if (
      typeof Blob !== 'undefined' &&
      error.response?.data instanceof Blob &&
      (error.response.data.type?.includes('json') || error.response.data.size < 8192)
    ) {
      try {
        const text = await error.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          error.response.data = parsed;
        }
      } catch {
        // Không phải JSON hợp lệ -> giữ nguyên để xử lý mặc định bên dưới
      }
    }

    // 2. Chuẩn hóa thông báo tiếng Việt cho các trường hợp mất mạng, timeout, vượt dung lượng (413) hoặc thao tác quá nhanh (429)
    if (!error.response) {
      const timeoutMsg = error.code === 'ECONNABORTED'
        ? 'Máy chủ phản hồi quá thời gian chờ. Vui lòng kiểm tra kết nối mạng và thử lại.'
        : 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng Internet hoặc Wi-Fi.';
      error.message = timeoutMsg;
      error.response = {
        status: 0,
        data: { success: false, message: timeoutMsg }
      };
      return Promise.reject(error);
    }

    if (error.response.status === 413) {
      const existingData = error.response.data && typeof error.response.data === 'object' ? error.response.data : {};
      const msg413 = existingData.message || 'Tệp tin hoặc dữ liệu gửi lên vượt quá dung lượng cho phép của cổng mạng.';
      error.response.data = { ...existingData, code: existingData.code || 'PAYLOAD_TOO_LARGE', message: msg413 };
    } else if (error.response.status === 429) {
      const existingData = error.response.data && typeof error.response.data === 'object' ? error.response.data : {};
      const msg429 = existingData.message || 'Bạn thao tác quá nhanh, vui lòng đợi vài giây rồi thử lại.';
      error.response.data = { ...existingData, message: msg429 };
    } else if ([502, 503, 504, 524].includes(error.response.status) && typeof error.response.data !== 'object') {
      error.response.data = {
        success: false,
        code: 'GATEWAY_TIMEOUT',
        message: 'Máy chủ đang bận hoặc kết nối phản hồi chậm. Bạn vui lòng đợi vài giây rồi bấm thử lại nhé.'
      };
    } else if (
      error.response.status === 403 &&
      error.response.data?.code === 'MODULE_DISABLED_BY_SUPERADMIN' &&
      !reqUrl.includes('/auth/me')
    ) {
      // Nếu Quản trị Tổng vừa tắt/bật Add-on của trường khi trình duyệt đang mở -> tự đồng bộ lại danh sách Module ngay lập tức
      const now = Date.now();
      if (now - lastTenantSyncAt > 5000 && localStorage.getItem('token')) {
        lastTenantSyncAt = now;
        api
          .get('/auth/me')
          .then((meRes) => {
            if (meRes.data?.tenant) {
              syncStoredTenantModules(meRes.data.tenant);
            }
          })
          .catch(() => {});
      }
    }

    // 3. Xử lý hết hạn phiên 401 an toàn giữa Admin Tổng Đa Trường và Tài khoản từng Trường
    // Không bao giờ đăng xuất tài khoản Web nếu lỗi 401 đến từ mật khẩu máy chấm công vật lý (DEVICE_AUTH_FAILED)
    const errCode = String(error.response.data?.code || '').toUpperCase();
    const isAuthAttemptOrPasswordCheck =
      errCode === 'DEVICE_AUTH_FAILED' ||
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/multi-school/login') ||
      reqUrl.includes('/auth/change-password') ||
      reqUrl.includes('/auth/me/password') ||
      reqUrl.includes('/multi-school/me/password');

    if (error.response.status === 401 && !isAuthAttemptOrPasswordCheck) {
      const currentToken = localStorage.getItem('token');
      const superToken = localStorage.getItem('superadmin_token');
      const isMultiSchoolEndpoint = reqUrl.startsWith('/multi-school');

      // Nếu Admin Tổng đang vào quản lý 1 trường mà phiên 4h của trường hết hạn -> quay về trang Đa Trường êm ái
      if (!isMultiSchoolEndpoint && superToken && currentToken && superToken !== currentToken) {
        localStorage.setItem('token', superToken);
        const superUser = localStorage.getItem('superadmin_user');
        if (superUser) localStorage.setItem('user', superUser);
        localStorage.removeItem('tenant');
        if (!isRedirectingAuth && window.location.pathname !== '/multi-school') {
          isRedirectingAuth = true;
          window.location.assign('/multi-school');
        }
        return Promise.reject(error);
      }

      clearAuthSession();
      if (!isRedirectingAuth && window.location.pathname !== '/login') {
        isRedirectingAuth = true;
        window.location.assign('/login');
      }
    }

    return Promise.reject(error);
  }
);

export default api;
