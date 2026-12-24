'use strict';

const express = require('express');
const router = express.Router();
const {
  platformAuthMiddleware,
  requirePlatformRole
} = require('../middlewares/platformAuthMiddleware');
const { authLimiter } = require('../middlewares/rateLimiterMiddleware');
const { platformAuditContextMiddleware } = require('../../utils/platformAuditContext');
const {
  previewSchoolPurgeHandler,
  executeSchoolPurgeHandler
} = require('../controllers/superAdminSchoolPurgeController');
const {
  getPublicSystemMeta,
  loginSuperAdmin,
  sendLoginMfaEmailCodeHandler,
  verifySuperAdminMfaLoginHandler,
  getSuperAdminMe,
  updateSuperAdminPersonalProfile,
  setupSuperAdmin2fa,
  enableSuperAdmin2fa,
  setupSuperAdminEmail2fa,
  enableSuperAdminEmail2fa,
  switchSuperAdmin2faMethodHandler,
  disableSuperAdmin2fa,
  changeSuperAdminPassword,
  listAllSchoolsOverview,
  searchSchoolsLookupHandler,
  getPlatformGrowthReportHandler,
  getSchoolDetailedReportHandler,
  getSystemSettingsHandler,
  updateSystemSettingsHandler,
  testSystemEmailHandler,
  listPlatformAuditLogsHandler,
  listSchoolOperationalLogsHandler,
  dispatchSchoolNotificationHandler,
  createSchoolWithAdmin,
  updateSchoolAndAdmin,
  toggleSchoolStatusHandler,
  enterSchoolWorkspace,
  listSchoolAccountsHandler,
  createSchoolAccountHandler,
  updateSchoolAccountHandler,
  checkPlatformAccountAvailabilityHandler,
  listCrossSchoolDuplicateAccountsHandler,
  separateCrossSchoolDuplicateAccountsHandler
} = require('../controllers/multiSchoolAdminController');
const {
  listSchoolCampusesBySuperAdmin,
  createSchoolCampusBySuperAdmin,
  updateSchoolCampusBySuperAdmin,
  deleteSchoolCampusBySuperAdmin,
  setSchoolCampusLockBySuperAdmin
} = require('../controllers/superAdminCampusController');
const {
  getPlatformNutritionOverviewHandler,
  reseedPlatformNutritionDefaultsHandler,
  listPlatformIngredientsHandler,
  createPlatformIngredientHandler,
  updatePlatformIngredientHandler,
  deletePlatformIngredientHandler,
  listPlatformDishesHandler,
  createPlatformDishHandler,
  updatePlatformDishHandler,
  deletePlatformDishHandler,
  listPlatformMenuTemplatesHandler,
  createPlatformMenuTemplateHandler,
  updatePlatformMenuTemplateHandler,
  togglePlatformMenuTemplateStatusHandler,
  deletePlatformMenuTemplateHandler,
  autoGeneratePlatformMenuTemplateHandler
} = require('../controllers/platformNutritionController');

router.use(platformAuditContextMiddleware);

router.get('/public-meta', getPublicSystemMeta);
router.post('/login', authLimiter, loginSuperAdmin);
router.post('/mfa/send-email', authLimiter, sendLoginMfaEmailCodeHandler);
router.post('/verify-mfa', authLimiter, verifySuperAdminMfaLoginHandler);

router.use(platformAuthMiddleware);
router.get('/me', getSuperAdminMe);
router.put('/me/profile', authLimiter, updateSuperAdminPersonalProfile);
router.post('/me/2fa/setup', authLimiter, setupSuperAdmin2fa);
router.post('/me/2fa/enable', authLimiter, enableSuperAdmin2fa);
router.post('/me/2fa/email/setup', authLimiter, setupSuperAdminEmail2fa);
router.post('/me/2fa/email/enable', authLimiter, enableSuperAdminEmail2fa);
router.patch('/me/2fa/method', authLimiter, switchSuperAdmin2faMethodHandler);
router.post('/me/2fa/disable', authLimiter, disableSuperAdmin2fa);
router.post('/me/password', authLimiter, changeSuperAdminPassword);
router.get('/schools/lookup', searchSchoolsLookupHandler);
router.get('/accounts/check-availability', checkPlatformAccountAvailabilityHandler);
router.get('/accounts/duplicates', listCrossSchoolDuplicateAccountsHandler);
router.post('/accounts/duplicates/separate', requirePlatformRole(['platform_lead']), separateCrossSchoolDuplicateAccountsHandler);
router.get('/schools', listAllSchoolsOverview);
router.get('/growth-report', getPlatformGrowthReportHandler);
router.get('/schools/:id/report', getSchoolDetailedReportHandler);
router.get('/schools/:id/accounts', listSchoolAccountsHandler);
router.post('/schools/:id/accounts', requirePlatformRole(['platform_lead']), createSchoolAccountHandler);
router.patch('/schools/:id/accounts/:accountId', requirePlatformRole(['platform_lead']), updateSchoolAccountHandler);
// NOTE: SuperAdmin KHÔNG test Webhook thay trường (khóa bí mật thuộc về trường) — trường tự test tại Cài đặt máy chấm công.
router.get('/schools/:id/campuses', listSchoolCampusesBySuperAdmin);
router.post('/schools/:id/campuses', requirePlatformRole(['platform_lead']), createSchoolCampusBySuperAdmin);
router.put('/schools/:id/campuses/:campusId', requirePlatformRole(['platform_lead']), updateSchoolCampusBySuperAdmin);
router.delete('/schools/:id/campuses/:campusId', requirePlatformRole(['platform_lead']), deleteSchoolCampusBySuperAdmin);
router.patch('/schools/:id/campuses/:campusId/lock', requirePlatformRole(['platform_lead']), setSchoolCampusLockBySuperAdmin);
router.post('/schools/purge-preview', requirePlatformRole(['platform_lead']), previewSchoolPurgeHandler);
router.post('/schools/purge', requirePlatformRole(['platform_lead']), executeSchoolPurgeHandler);
router.get('/schools/:id/purge-preview', requirePlatformRole(['platform_lead']), previewSchoolPurgeHandler);
router.delete('/schools/:id', requirePlatformRole(['platform_lead']), executeSchoolPurgeHandler);
router.post('/schools', requirePlatformRole(['platform_lead']), createSchoolWithAdmin);
router.put('/schools/:id', requirePlatformRole(['platform_lead']), updateSchoolAndAdmin);
router.patch('/schools/:id/status', requirePlatformRole(['platform_lead']), toggleSchoolStatusHandler);
router.post('/schools/:id/enter', requirePlatformRole(['platform_lead']), enterSchoolWorkspace);
router.get('/settings', getSystemSettingsHandler);
router.put('/settings', requirePlatformRole(['platform_lead']), updateSystemSettingsHandler);
router.post('/settings/test-email', requirePlatformRole(['platform_lead']), testSystemEmailHandler);
router.get('/audit-logs', listPlatformAuditLogsHandler);
router.get('/school-logs', listSchoolOperationalLogsHandler);
router.post('/notifications/dispatch', requirePlatformRole(['platform_lead']), dispatchSchoolNotificationHandler);

// ===== KHO MÓN ĂN CHUẨN & BỘ THỰC ĐƠN TUẦN MẪU TOÀN HỆ THỐNG =====
router.get('/nutrition/library', getPlatformNutritionOverviewHandler);
router.post('/nutrition/reseed', requirePlatformRole(['platform_lead']), reseedPlatformNutritionDefaultsHandler);

router.get('/nutrition/ingredients', listPlatformIngredientsHandler);
router.post('/nutrition/ingredients', requirePlatformRole(['platform_lead']), createPlatformIngredientHandler);
router.put('/nutrition/ingredients/:id', requirePlatformRole(['platform_lead']), updatePlatformIngredientHandler);
router.delete('/nutrition/ingredients/:id', requirePlatformRole(['platform_lead']), deletePlatformIngredientHandler);

router.get('/nutrition/dishes', listPlatformDishesHandler);
router.post('/nutrition/dishes', requirePlatformRole(['platform_lead']), createPlatformDishHandler);
router.put('/nutrition/dishes/:id', requirePlatformRole(['platform_lead']), updatePlatformDishHandler);
router.delete('/nutrition/dishes/:id', requirePlatformRole(['platform_lead']), deletePlatformDishHandler);

router.get('/nutrition/menu-templates', listPlatformMenuTemplatesHandler);
router.post('/nutrition/menu-templates/auto-generate', requirePlatformRole(['platform_lead']), autoGeneratePlatformMenuTemplateHandler);
router.post('/nutrition/menu-templates', requirePlatformRole(['platform_lead']), createPlatformMenuTemplateHandler);
router.put('/nutrition/menu-templates/:id', requirePlatformRole(['platform_lead']), updatePlatformMenuTemplateHandler);
router.patch('/nutrition/menu-templates/:id/status', requirePlatformRole(['platform_lead']), togglePlatformMenuTemplateStatusHandler);
router.delete('/nutrition/menu-templates/:id', requirePlatformRole(['platform_lead']), deletePlatformMenuTemplateHandler);

module.exports = router;
