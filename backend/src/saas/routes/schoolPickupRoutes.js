'use strict';

const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { requireSecurityGuardForGateAndPickup } = require('../../middlewares/subRoleAccessMiddleware');
const {
  listPickupRecords,
  listPickupClassrooms,
  createPickupRecord,
  confirmPickupRecord,
  cancelPickupRecord,
  getClassroomPickupRoster,
  directHandover,
  undoHandover
} = require('../../controllers/pickupController');
const {
  searchStudents,
  requestPickupOtp,
  verifyPickupOtp
} = require('../../controllers/guardController');
const { getRequestSaasMode, isPickupAllowed } = require('../utils/saasMode');

// Defense-in-depth: Pickups module gating
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isPickupAllowed(saasMode)) {
    return next('router');
  }
  next();
});

router.use(schoolAuthMiddleware);
router.use(requireSecurityGuardForGateAndPickup);

router.get('/classrooms', roleCheck(['teacher', 'admin', 'principal', 'guard']), listPickupClassrooms);
router.get('/students-search', roleCheck(['teacher', 'admin', 'principal', 'guard']), searchStudents);
router.post('/pickup-otp', roleCheck(['teacher', 'admin', 'principal', 'guard']), requestPickupOtp);
router.post('/pickup-otp/:id/verify', roleCheck(['teacher', 'admin', 'principal', 'guard']), verifyPickupOtp);
router.get('/class-roster/:classroomId', roleCheck(['teacher', 'admin', 'principal', 'guard']), getClassroomPickupRoster);
router.post('/direct-handover', roleCheck(['teacher', 'admin', 'principal', 'guard']), directHandover);
router.post('/:id/undo-handover', roleCheck(['teacher', 'admin', 'principal', 'guard']), undoHandover);
router.get('/today', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), listPickupRecords);
router.get('/records', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), listPickupRecords);
router.get('/', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), listPickupRecords);
router.post('/', roleCheck(['parent', 'admin']), createPickupRecord);
router.patch('/:id/confirm', roleCheck(['teacher', 'admin', 'guard', 'principal']), confirmPickupRecord);
router.patch('/:id/cancel', roleCheck(['parent', 'admin']), cancelPickupRecord);

module.exports = router;
