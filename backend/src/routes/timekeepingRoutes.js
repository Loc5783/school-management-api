const express = require('express');
const {
  approveCorrectionRequest,
  cancelAdjustment,
  createAdjustmentDraft,
  createCorrectionRequest,
  getDeviceEvents,
  getDailyTimekeeping,
  getMyAdjustment,
  getMyTimekeeping,
  getPendingCorrectionRequests,
  kioskCheckIn,
  listMyAdjustments,
  manualCheckIn,
  manualCheckOut,
  manualTimekeepingOverride,
  receiveDeviceEvent,
  recalculateAttendance,
  rejectCorrectionRequest,
  submitAdjustmentDraft,
  updateAdjustmentDraft
} = require('../controllers/timekeepingController');
const deviceCtrl = require('../controllers/timekeepingDeviceController');
const auth = require('../middlewares/authMiddleware');
const deviceAuth = require('../middlewares/deviceAuthMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const overtime = require('../controllers/overtimeController');

const router = express.Router();
const employeeRoles = ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];
const approvalRoles = ['admin', 'principal'];
const adjustmentRoles = employeeRoles;

// Raw machine logs bypass staff JWT and use a dedicated device secret.
router.post('/device-events', deviceAuth, receiveDeviceEvent);

router.use(auth);
router.use(require('../middlewares/hrAccessAuditMiddleware')('timekeeping'));

router.post('/check-in', roleCheck(employeeRoles), manualCheckIn);
router.post('/check-out', roleCheck(employeeRoles), manualCheckOut);
router.post('/kiosk/check-in', roleCheck(employeeRoles), kioskCheckIn);

// State-machine endpoints for adjustment drafts and submissions.
router.post('/adjustments', roleCheck(adjustmentRoles), createAdjustmentDraft);
router.get('/adjustments', roleCheck(employeeRoles), listMyAdjustments);
router.get('/adjustments/:id', roleCheck(employeeRoles), getMyAdjustment);
router.patch('/adjustments/:id', roleCheck(adjustmentRoles), updateAdjustmentDraft);
router.post('/adjustments/:id/submit', roleCheck(adjustmentRoles), submitAdjustmentDraft);
router.post('/adjustments/:id/cancel', roleCheck(employeeRoles), cancelAdjustment);

// Compatibility for the existing client: creates and submits in one request.
router.post('/corrections', roleCheck(employeeRoles), createCorrectionRequest);
router.get('/my-corrections', roleCheck(employeeRoles), listMyAdjustments);
router.get('/corrections/mine', roleCheck(employeeRoles), listMyAdjustments);
router.get('/me', roleCheck(employeeRoles), getMyTimekeeping);
router.get('/daily', roleCheck(['admin', 'principal', 'hr']), getDailyTimekeeping);
router.post('/manual-override', roleCheck(['admin', 'principal', 'hr']), manualTimekeepingOverride);

// Module Bảng chấm công tháng & Định mức lương Kế toán
const timesheetCtrl = require('../modules/timesheet');
router.get('/timesheet/monthly', roleCheck(['admin', 'principal', 'hr', 'accountant']), timesheetCtrl.getMonthlyTimesheet);
router.get('/timesheet/me', roleCheck(['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), timesheetCtrl.getPersonalMonthlyTimesheet);
router.get('/payroll-salary-configs', roleCheck(['admin', 'principal', 'accountant']), timesheetCtrl.getAccountantSalaryConfigs);
router.patch('/payroll-salary-configs/:employeeId', roleCheck(['admin', 'accountant']), timesheetCtrl.patchAccountantSalaryConfig);
router.post('/overtime', roleCheck(['chef', 'guard']), overtime.createOvertime);
router.get('/overtime/me', roleCheck(employeeRoles), overtime.myOvertime);
router.get('/overtime', roleCheck(['admin', 'principal', 'hr']), overtime.listOvertime);
router.patch('/overtime/:id/review', roleCheck(['admin', 'principal']), overtime.reviewOvertime);
router.get('/overtime-rates', roleCheck(['admin', 'principal', 'hr']), overtime.listRates);
router.put('/overtime-rates/:employeeId', roleCheck(['admin', 'hr']), overtime.setRate);

router.get('/corrections/pending', roleCheck([...approvalRoles, 'hr']), getPendingCorrectionRequests);
router.patch('/corrections/:id/approve', roleCheck([...approvalRoles, 'hr']), approveCorrectionRequest);
router.patch('/corrections/:id/reject', roleCheck([...approvalRoles, 'hr']), rejectCorrectionRequest);
router.post('/recalculate/:date', roleCheck(approvalRoles), recalculateAttendance);

router.get('/device-events', roleCheck(approvalRoles), getDeviceEvents);

// Timekeeping Device, Local LAN Connector (127.0.0.1:18686), Dynamic Webhook & Live SSE Stream
router.post('/live-stream-ticket', roleCheck(['admin', 'principal', 'teacher', 'guard', 'hr', 'chef']), (req, res) => {
  if (!req.user || !req.tenant) {
    return res.status(401).json({ success: false, message: 'Phiên làm việc không hợp lệ' });
  }
  const { generateSseStreamTicket } = require('../saas/utils/saasJwt');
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
