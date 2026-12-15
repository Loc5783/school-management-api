const express = require('express');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { requireSecurityGuardForGateAndPickup } = require('../middlewares/subRoleAccessMiddleware');
const controller = require('../controllers/pickupController');
const {
  searchStudents,
  requestPickupOtp,
  verifyPickupOtp
} = require('../controllers/guardController');

const router = express.Router();
router.use(auth);
router.use(requireSecurityGuardForGateAndPickup);
router.get('/classrooms', roleCheck(['teacher', 'admin', 'principal', 'guard']), controller.listPickupClassrooms);
router.get('/students-search', roleCheck(['teacher', 'admin', 'principal', 'guard']), searchStudents);
router.post('/pickup-otp', roleCheck(['teacher', 'admin', 'principal', 'guard']), requestPickupOtp);
router.post('/pickup-otp/:id/verify', roleCheck(['teacher', 'admin', 'principal', 'guard']), verifyPickupOtp);
router.get('/class-roster/:classroomId', roleCheck(['teacher', 'admin', 'principal', 'guard']), controller.getClassroomPickupRoster);
router.post('/direct-handover', roleCheck(['teacher', 'admin', 'principal', 'guard']), controller.directHandover);
router.post('/:id/undo-handover', roleCheck(['teacher', 'admin', 'principal', 'guard']), controller.undoHandover);
router.get('/today', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), controller.listPickupRecords);
router.get('/records', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), controller.listPickupRecords);
router.get('/', roleCheck(['parent', 'teacher', 'admin', 'principal', 'guard']), controller.listPickupRecords);
router.post('/', roleCheck(['parent', 'admin']), controller.createPickupRecord);
router.patch('/:id/confirm', roleCheck(['teacher', 'admin', 'guard', 'principal']), controller.confirmPickupRecord);
router.patch('/:id/cancel', roleCheck(['parent', 'admin']), controller.cancelPickupRecord);

module.exports = router;
