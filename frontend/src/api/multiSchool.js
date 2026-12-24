import api from './axiosConfig';

const superAdminHeaders = () => {
  const superToken = localStorage.getItem('superadmin_token') || localStorage.getItem('token');
  return superToken ? { Authorization: `Bearer ${superToken}` } : {};
};

const SHORT_DEDUP_TTL_MS = 2500;
const shortDedupMap = new Map();
const runShortDedupGet = (cacheKey, fetcher) => {
  const now = Date.now();
  const cached = shortDedupMap.get(cacheKey);
  if (cached && (cached.inFlight || now - cached.at < SHORT_DEDUP_TTL_MS)) {
    return cached.promise;
  }
  const p = fetcher()
    .then((res) => {
      shortDedupMap.set(cacheKey, { promise: Promise.resolve(res), at: Date.now(), inFlight: false });
      return res;
    })
    .catch((err) => {
      shortDedupMap.delete(cacheKey);
      throw err;
    });
  shortDedupMap.set(cacheKey, { promise: p, at: now, inFlight: true });
  return p;
};

// API công khai nhẹ cho toàn hệ thống (System Banner lọc đúng theo mã trường nếu có, Thương hiệu & Tham số chuẩn)
export const getPublicSystemMeta = (schoolCode) =>
  runShortDedupGet(`public-meta::${schoolCode || ''}`, () =>
    api.get('/multi-school/public-meta', {
      params: schoolCode ? { schoolCode } : undefined
    })
  );

// API dành cho Admin Tổng Hệ thống Đa Trường (SuperAdmin)
export const loginSuperAdmin = (data) => api.post('/multi-school/login', data);
export const sendSuperAdminLoginMfaEmail = (challengeToken) =>
  api.post(
    '/auth/mfa/send-email',
    {},
    { headers: challengeToken ? { Authorization: `Bearer ${challengeToken}` } : {} }
  );
export const verifySuperAdminMfa = (challengeToken, totpCode, method) =>
  api.post(
    '/multi-school/verify-mfa',
    { totpCode, ...(method ? { method } : {}) },
    { headers: challengeToken ? { Authorization: `Bearer ${challengeToken}` } : {} }
  );
export const getSuperAdminMe = () => api.get('/multi-school/me', { headers: superAdminHeaders() });
export const updateSuperAdminProfile = (data) =>
  api.put('/multi-school/me/profile', data, { headers: superAdminHeaders() });
export const setupSuperAdmin2fa = (data) => api.post('/multi-school/me/2fa/setup', data, { headers: superAdminHeaders() });
export const enableSuperAdmin2fa = (data) => api.post('/multi-school/me/2fa/enable', data, { headers: superAdminHeaders() });
export const setupSuperAdminEmail2fa = (data) =>
  api.post('/multi-school/me/2fa/email/setup', data, { headers: superAdminHeaders() });
export const enableSuperAdminEmail2fa = (data) =>
  api.post('/multi-school/me/2fa/email/enable', data, { headers: superAdminHeaders() });
export const switchSuperAdmin2faMethod = (method) =>
  api.patch('/multi-school/me/2fa/method', { method }, { headers: superAdminHeaders() });
export const disableSuperAdmin2fa = (data) => api.post('/multi-school/me/2fa/disable', data, { headers: superAdminHeaders() });
export const changeSuperAdminPassword = (data) => api.post('/multi-school/me/password', data, { headers: superAdminHeaders() });
export const getSuperAdminSchools = (params = {}) =>
  api.get('/multi-school/schools', { params, headers: superAdminHeaders() });
export const checkSuperAdminAccountAvailability = (params = {}) =>
  api.get('/multi-school/accounts/check-availability', { params, headers: superAdminHeaders() });
export const getSuperAdminDuplicateAccounts = () =>
  runShortDedupGet('sa-dup-accounts', () =>
    api.get('/multi-school/accounts/duplicates', { headers: superAdminHeaders() })
  );
export const separateSuperAdminDuplicateAccounts = (data = { dryRun: false }) => {
  shortDedupMap.delete('sa-dup-accounts');
  return api.post('/multi-school/accounts/duplicates/separate', data, { headers: superAdminHeaders() });
};
export const searchSuperAdminSchoolsLookup = (params = {}) =>
  api.get('/multi-school/schools/lookup', { params, headers: superAdminHeaders() });
export const getSuperAdminGrowthReport = (range = '12m', includeDemo = false) =>
  api.get('/multi-school/growth-report', {
    params: {
      range,
      ...(includeDemo ? { includeDemo: '1' } : {})
    },
    headers: superAdminHeaders()
  });
export const getSuperAdminSchoolReport = (id) => api.get(`/multi-school/schools/${id}/report`, { headers: superAdminHeaders() });
export const getSuperAdminSchoolAccounts = (schoolId, params = {}) =>
  api.get(`/multi-school/schools/${schoolId}/accounts`, { params, headers: superAdminHeaders() });
export const createSuperAdminSchoolAccount = (schoolId, data) =>
  api.post(`/multi-school/schools/${schoolId}/accounts`, data, { headers: superAdminHeaders() });
export const updateSuperAdminSchoolAccount = (schoolId, accountId, data) =>
  api.patch(`/multi-school/schools/${schoolId}/accounts/${accountId}`, data, { headers: superAdminHeaders() });
export const createSchoolWithAdmin = (data) => api.post('/multi-school/schools', data, { headers: superAdminHeaders() });
export const updateSchoolAndAdmin = (id, data) => api.put(`/multi-school/schools/${id}`, data, { headers: superAdminHeaders() });
export const toggleSuperAdminSchoolStatus = (id, data) =>
  api.patch(`/multi-school/schools/${id}/status`, data, { headers: superAdminHeaders() });
export const previewSuperAdminSchoolPurge = (schoolIds = []) =>
  api.post('/multi-school/schools/purge-preview', { schoolIds }, { headers: superAdminHeaders() });
export const executeSuperAdminSchoolPurge = (data) =>
  api.post('/multi-school/schools/purge', data, { headers: superAdminHeaders() });
export const enterSchoolWorkspace = (id, data = {}) =>
  api.post(`/multi-school/schools/${id}/enter`, data, { headers: superAdminHeaders() });
export const getSuperAdminSystemSettings = () => api.get('/multi-school/settings', { headers: superAdminHeaders() });
export const updateSuperAdminSystemSettings = (data) => api.put('/multi-school/settings', data, { headers: superAdminHeaders() });
export const testSuperAdminSystemEmail = (data) =>
  api.post('/multi-school/settings/test-email', data, { headers: superAdminHeaders() });
export const getSuperAdminAuditLogs = (params = {}) => api.get('/multi-school/audit-logs', { params, headers: superAdminHeaders() });
export const getSuperAdminSchoolLogs = (params = {}) => api.get('/multi-school/school-logs', { params, headers: superAdminHeaders() });
// NOTE: SuperAdmin không test Webhook thay trường — trường tự test bằng khóa bí mật riêng tại Cài đặt máy chấm công.
export const getSuperAdminSchoolCampuses = (id) =>
  api.get(`/multi-school/schools/${id}/campuses`, { headers: superAdminHeaders() });
export const createSuperAdminSchoolCampus = (id, data) =>
  api.post(`/multi-school/schools/${id}/campuses`, data, { headers: superAdminHeaders() });
export const updateSuperAdminSchoolCampus = (id, campusId, data) =>
  api.put(`/multi-school/schools/${id}/campuses/${campusId}`, data, { headers: superAdminHeaders() });
export const deleteSuperAdminSchoolCampus = (id, campusId) =>
  api.delete(`/multi-school/schools/${id}/campuses/${campusId}`, { headers: superAdminHeaders() });
export const setSuperAdminSchoolCampusLock = (id, campusId, data) =>
  api.patch(`/multi-school/schools/${id}/campuses/${campusId}/lock`, data, { headers: superAdminHeaders() });
export const dispatchSuperAdminNotification = (data) => api.post('/multi-school/notifications/dispatch', data, { headers: superAdminHeaders() });

// API Kho Món ăn Chuẩn & Bộ Thực đơn Tuần Mẫu Mặc định (SuperAdmin)
export const getPlatformNutritionLibrary = () =>
  api.get('/multi-school/nutrition/library', { headers: superAdminHeaders() });
export const reseedPlatformNutritionDefaults = () =>
  api.post('/multi-school/nutrition/reseed', {}, { headers: superAdminHeaders() });
export const createPlatformIngredient = (data) =>
  api.post('/multi-school/nutrition/ingredients', data, { headers: superAdminHeaders() });
export const updatePlatformIngredient = (id, data) =>
  api.put(`/multi-school/nutrition/ingredients/${id}`, data, { headers: superAdminHeaders() });
export const deletePlatformIngredient = (id) =>
  api.delete(`/multi-school/nutrition/ingredients/${id}`, { headers: superAdminHeaders() });
export const createPlatformDish = (data) =>
  api.post('/multi-school/nutrition/dishes', data, { headers: superAdminHeaders() });
export const updatePlatformDish = (id, data) =>
  api.put(`/multi-school/nutrition/dishes/${id}`, data, { headers: superAdminHeaders() });
export const deletePlatformDish = (id) =>
  api.delete(`/multi-school/nutrition/dishes/${id}`, { headers: superAdminHeaders() });
export const createPlatformMenuTemplate = (data) =>
  api.post('/multi-school/nutrition/menu-templates', data, { headers: superAdminHeaders() });
export const autoGeneratePlatformMenuTemplate = (data) =>
  api.post('/multi-school/nutrition/menu-templates/auto-generate', data, { headers: superAdminHeaders() });
export const updatePlatformMenuTemplate = (id, data) =>
  api.put(`/multi-school/nutrition/menu-templates/${id}`, data, { headers: superAdminHeaders() });
export const togglePlatformMenuTemplateStatus = (id, status) =>
  api.patch(`/multi-school/nutrition/menu-templates/${id}/status`, { status }, { headers: superAdminHeaders() });
export const deletePlatformMenuTemplate = (id, params = {}) =>
  api.delete(`/multi-school/nutrition/menu-templates/${id}`, { params, headers: superAdminHeaders() });

// API quản lý Phân hiệu / Cơ sở & Cài đặt Hệ thống Vận hành trong phạm vi từng trường (Admin trường)
export const getSchoolCampuses = () => api.get('/system/campuses');
export const updateSchoolSystemSettings = (data) => api.put('/system/school-info', data);
export const createCampus = (data) => api.post('/system/campuses', data);
export const updateCampus = (campusCode, data) => api.put(`/system/campuses/${encodeURIComponent(campusCode)}`, data);
export const deleteCampus = (campusCode) => api.delete(`/system/campuses/${encodeURIComponent(campusCode)}`);
