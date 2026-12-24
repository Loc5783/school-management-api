const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const saasDeviceAuth = require('../../middlewares/saasDeviceAuthMiddleware');
const { deviceIngestLimiter } = require('../middlewares/rateLimiterMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const hrAccessAudit = require('../../middlewares/hrAccessAuditMiddleware');
const {
  approveCorrectionRequest,
  cancelAdjustment,
  createAdjustmentDraft,
  createCorrectionRequest,
  getDailyTimekeeping,
  getMyAdjustment,
  getMyTimekeeping,
  getPendingCorrectionRequests,
  kioskCheckIn,
  listMyAdjustments,
  manualCheckIn,
  manualCheckOut,
  manualTimekeepingOverride,
  recalculateAttendance,
  receiveDeviceEvent,
  rejectCorrectionRequest,
  submitAdjustmentDraft,
  updateAdjustmentDraft,
  getDeviceEvents
} = require('../../controllers/timekeepingController');
const deviceCtrl = require('../../controllers/timekeepingDeviceController');
const webhookTestAuth = require('../../middlewares/webhookTestAuthMiddleware');
const { pingWebhook, handleWebhook } = require('../../controllers/timekeepingWebhookController');
const { getRequestSaasMode, isHrAllowed, isFinanceAllowed } = require('../utils/saasMode');

const rawWebhookBody = express.raw({ type: '*/*', limit: '10mb' });

// Defense-in-depth: Timekeeping module is strictly allowed in phase1d and phase1e
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isHrAllowed(saasMode)) {
    return next('router');
  }
  next();
});

// Hardware machine ingest endpoint & schoolCode webhook alias (`/api/timekeeping/webhook/:schoolCode`):
router.post('/device-events', deviceIngestLimiter, saasDeviceAuth, receiveDeviceEvent);
router.get('/webhook', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/webhook/:schoolCode', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.post('/webhook', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/webhook/token/:token/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/webhook/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);

// Explicitly gate unapproved timekeeping submodules so they cleanly fall through to tenantFeatureGate (501)
const UNAPPROVED_TIMEKEEPING_PREFIXES = [
  '/overtime',
  '/overtime-rates'
];

router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (req.path.startsWith('/kiosk') && !isFinanceAllowed(saasMode)) {
    return next('router');
  }
  if (UNAPPROVED_TIMEKEEPING_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return next('router');
  }
  if (req.method === 'GET' && req.path === '/device-events') {
    return next('router');
  }
  next();
});

// Common middleware chain: School auth -> Timekeeping access audit
router.use(schoolAuthMiddleware);
router.use(hrAccessAudit('timekeeping'));

const employeeRoles = ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];
const approvalRoles = ['admin', 'principal'];
// Cho phép guard gửi phiếu bổ sung công trên môi trường vận hành (phase1e+), giữ tương thích gate phase1d cho /adjustments
const allowAdjustmentWrite = (req, res, next) => {
  if (req.user?.role === 'guard' && !isFinanceAllowed(getRequestSaasMode(req))) {
    return res.status(403).json({ message: 'Bạn không có quyền thực hiện hành động này' });
  }
  return roleCheck(employeeRoles)(req, res, next);
};

// 1. Web Check-in, Kiosk Code Check-in & Inquiries
router.post('/check-in', roleCheck(employeeRoles), manualCheckIn);
router.post('/check-out', roleCheck(employeeRoles), manualCheckOut);
router.post('/kiosk/check-in', roleCheck(employeeRoles), kioskCheckIn);
router.get('/me', roleCheck(employeeRoles), getMyTimekeeping);
router.get('/daily', roleCheck(['admin', 'principal', 'hr']), getDailyTimekeeping);
router.post('/manual-override', roleCheck(['admin', 'principal', 'hr']), manualTimekeepingOverride);

// 2. Adjustments State Machine
router.post('/adjustments', allowAdjustmentWrite, createAdjustmentDraft);
router.get('/adjustments', roleCheck(employeeRoles), listMyAdjustments);
router.post('/adjustments/:id/submit', allowAdjustmentWrite, submitAdjustmentDraft);
router.post('/adjustments/:id/cancel', roleCheck(employeeRoles), cancelAdjustment);
router.get('/adjustments/:id', roleCheck(employeeRoles), getMyAdjustment);
router.patch('/adjustments/:id', allowAdjustmentWrite, updateAdjustmentDraft);

// 3. Corrections Compatibility Endpoints
router.post('/corrections', roleCheck(employeeRoles), createCorrectionRequest);
router.get('/my-corrections', roleCheck(employeeRoles), listMyAdjustments);
router.get('/corrections/mine', roleCheck(employeeRoles), listMyAdjustments);
router.get('/corrections/pending', roleCheck([...approvalRoles, 'hr']), getPendingCorrectionRequests);
router.patch('/corrections/:id/approve', roleCheck([...approvalRoles, 'hr']), approveCorrectionRequest);
router.patch('/corrections/:id/reject', roleCheck([...approvalRoles, 'hr']), rejectCorrectionRequest);

// 4. Attendance Recalculation
router.post('/recalculate/:date', roleCheck(approvalRoles), recalculateAttendance);

// 5. Timekeeping Device, Local LAN Connector (127.0.0.1:18686), Dynamic Webhook & Live SSE Stream
router.post('/live-stream-ticket', roleCheck(['admin', 'principal', 'teacher', 'guard', 'hr', 'chef']), (req, res) => {
  if (!req.user || !req.tenant) {
    return res.status(401).json({ success: false, message: 'Phiên làm việc không hợp lệ' });
  }
  const { generateSseStreamTicket } = require('../utils/saasJwt');
  const ticket = generateSseStreamTicket(req.user, req.tenant, '60s');
  return res.json({ success: true, ticket });
});
router.get('/live-stream', roleCheck(['admin', 'principal', 'teacher', 'guard', 'hr', 'chef']), deviceCtrl.streamCampusLiveEvents);
router.get('/live-events', roleCheck(['admin', 'principal', 'teacher', 'guard', 'hr']), deviceCtrl.getCampusRecentLiveEvents);
router.get('/connector-package', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.downloadConnectorPackage);
router.post('/connector-grant', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.issueLocalConnectorGrant);
router.post('/devices/connector-enrich-scan', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.enrichConnectorLanScan);

router.get('/biometric-overview', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.getBiometricOverview);
router.put('/student-cards/:studentId', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.updateStudentAttendanceCard);
router.put('/biometric-faces/:subjectType/:subjectId', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.uploadBiometricFace);
router.delete('/biometric-faces/:subjectType/:subjectId', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.removeBiometricFace);
router.post('/biometric-faces/:subjectType/:subjectId/push', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.pushSingleBiometricPerson);

router.get('/devices', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.listDevices);
router.post('/devices', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.createDevice);
router.post('/devices/discover-lan', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.discoverLanDevices);
router.post('/devices/sync-all', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.syncAllDevicesSmart);
router.post('/devices/pull-all', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.pullAllDevicesFast);
router.post('/devices/quick-bidirectional-sync', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.quickBidirectionalSync);
router.post('/devices/simulate-webhook', roleCheck(['admin', 'principal']), deviceCtrl.simulateWebhook);
router.post('/devices/webhook-secret/rotate', roleCheck(['admin']), deviceCtrl.rotateWebhookSecret);
router.get('/devices-unmapped', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.getUnmappedEvents);
router.get('/devices/:id', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.getDeviceById);
router.patch('/devices/:id', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.updateDevice);
router.delete('/devices/:id', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.deleteDevice);
router.post('/devices/:id/test-connection', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.testDeviceConn);
router.post('/devices/:id/check-capacity', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.checkDeviceCapacity);
router.post('/devices/:id/pull-users', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.pullUsersFromDevice);
router.post('/devices/:id/link-pulled-user', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.linkPulledDeviceUser);
router.post('/devices/:id/import-to-web', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.importPulledUsersToWeb);
router.post('/devices/:id/push-sync', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.pushSmartSyncToDevice);
router.post('/devices/:id/quick-bidirectional-sync', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.quickBidirectionalSync);
router.post('/devices/:id/prune-inactive', roleCheck(['admin', 'principal']), deviceCtrl.pruneDeviceInactiveSlots);
router.post('/devices/:id/unlock-door', roleCheck(['admin', 'principal']), deviceCtrl.unlockDeviceDoor);
router.post('/devices/:id/connector-prepare', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.prepareConnectorAction);
router.post('/devices/:id/connector-ingest-pull', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.ingestConnectorPull);
router.post('/devices/:id/connector-complete-push', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.completeConnectorPush);
router.post('/devices/:id/configure-webhook', roleCheck(['admin', 'principal']), deviceCtrl.configureDeviceWebhook);
router.post('/devices/:id/unlock-serial', roleCheck(['admin']), deviceCtrl.unlockDeviceSerialByVendor);
router.post('/devices/:id/sync', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.triggerDeviceSync);
router.get('/devices/:id/person-mappings', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.listPersonMappings);
router.post('/devices/:id/person-mappings', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.upsertPersonMapping);
router.delete('/devices/:id/person-mappings/:mappingId', roleCheck(['admin', 'hr']), deviceCtrl.deletePersonMapping);
router.get('/devices/:id/sync-logs', roleCheck(['admin', 'principal', 'hr']), deviceCtrl.getSyncLogs);

module.exports = router;
