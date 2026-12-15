'use strict';

const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { requireSecurityGuardForGateAndPickup } = require('../../middlewares/subRoleAccessMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');
const controller = require('../../controllers/guardController');
const { getRequestSaasMode, isPickupAllowed } = require('../utils/saasMode');

const guardOrSupervisor = (allowedRoles) => async (req, res, next) => {
  try {
    if (allowedRoles.includes(req.user?.role)) return next();
    if (await hasSchoolWideReadAccessAsync(req.user, req)) return next();
    return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này' });
  } catch (err) {
    return next(err);
  }
};

// Defense-in-depth: Guard module gating
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isPickupAllowed(saasMode)) {
    return next('router');
  }
  next();
});

router.use(schoolAuthMiddleware);
router.use(requireSecurityGuardForGateAndPickup);

// Gate Operations
router.get('/dashboard', guardOrSupervisor(['guard', 'admin', 'principal']), controller.getDashboard);
router.get('/status', guardOrSupervisor(['guard', 'admin', 'principal']), controller.getDashboard);
router.get('/students', roleCheck(['guard', 'admin', 'principal']), controller.searchStudents);
router.get('/gate-events', roleCheck(['guard', 'admin', 'principal']), controller.listGateEvents);
router.post('/gate-events', roleCheck(['guard', 'admin', 'principal']), controller.recordGateEvent);
router.get('/visitors', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listVisitors);
router.post('/visitors', roleCheck(['guard', 'admin', 'principal']), controller.createVisitor);
router.patch('/visitors/:id/check-out', roleCheck(['guard', 'admin', 'principal']), controller.checkoutVisitor);

// Security Incidents
router.get('/incidents', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listIncidents);
router.post('/incidents', roleCheck(['guard', 'admin', 'principal']), controller.createIncident);
router.patch('/incidents/:id', roleCheck(['guard', 'admin', 'principal']), controller.updateIncident);
router.patch('/incidents/:id/acknowledge', roleCheck(['admin', 'principal']), controller.acknowledgeIncident);
router.patch('/incidents/:id/management-instruction', roleCheck(['admin', 'principal']), controller.addManagementInstruction);

// Shift Handovers
router.get('/handovers', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listHandovers);
router.get('/receivers', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listReceivers);
router.post('/handovers', roleCheck(['guard', 'admin', 'principal']), controller.createHandover);
router.patch('/handovers/:id/accept', roleCheck(['guard', 'admin', 'principal']), controller.acceptHandover);

// QR & OTP Pickups
router.post('/qr/resolve', roleCheck(['guard', 'admin', 'principal']), controller.resolveQrCode);
router.post('/pickup-otp', roleCheck(['guard', 'admin', 'principal']), controller.requestPickupOtp);
router.post('/pickup-otp/:id/verify', roleCheck(['guard', 'admin', 'principal']), controller.verifyPickupOtp);

// Deliveries
router.get('/deliveries', roleCheck(['guard', 'admin', 'principal']), controller.listSupplierDeliveries);
router.get('/deliveries/expected-orders', roleCheck(['guard', 'admin', 'principal']), controller.listExpectedDeliveries);
router.post('/deliveries', roleCheck(['guard', 'admin', 'principal']), controller.createSupplierDelivery);
router.patch('/deliveries/:id/check-out', roleCheck(['guard', 'admin', 'principal']), controller.checkoutSupplierDelivery);

// Emergency Mode
router.get('/emergency-mode', roleCheck(['guard', 'admin', 'principal', 'teacher']), controller.getEmergencyMode);
router.post('/emergency-mode', roleCheck(['guard', 'admin', 'principal']), controller.activateEmergencyMode);
router.patch('/emergency-mode/:id/resolve', guardOrSupervisor(['guard', 'admin', 'principal']), controller.resolveEmergencyMode);
router.get('/reports', roleCheck(['admin', 'principal']), controller.getGuardReport);

module.exports = router;
