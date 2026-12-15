const express = require('express');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { requireSecurityGuardForGateAndPickup } = require('../middlewares/subRoleAccessMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');
const controller = require('../controllers/guardController');
const devices = require('../controllers/guardDeviceController');

const guardOrSupervisor = (allowedRoles) => async (req, res, next) => {
    try {
        if (allowedRoles.includes(req.user?.role)) return next();
        if (await hasSchoolWideReadAccessAsync(req.user, req)) return next();
        return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này' });
    } catch (err) {
        return next(err);
    }
};

const router = express.Router();
router.use(auth);
router.use(requireSecurityGuardForGateAndPickup);

// Vận hành cổng (bảo vệ, hiệu trưởng, quản trị viên và tổng phụ trách xem trực cổng)
router.get('/dashboard', guardOrSupervisor(['guard', 'admin', 'principal']), controller.getDashboard);
router.get('/status', guardOrSupervisor(['guard', 'admin', 'principal']), controller.getDashboard);
router.get('/students', roleCheck(['guard', 'admin', 'principal']), controller.searchStudents);
router.get('/gate-events', roleCheck(['guard', 'admin', 'principal']), controller.listGateEvents);
router.post('/gate-events', roleCheck(['guard', 'admin', 'principal']), controller.recordGateEvent);
router.get('/visitors', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listVisitors);
router.post('/visitors', roleCheck(['guard', 'admin', 'principal']), controller.createVisitor);
router.patch('/visitors/:id/check-out', roleCheck(['guard', 'admin', 'principal']), controller.checkoutVisitor);

// Quản lý sự cố an ninh & an toàn trường học
router.get('/incidents', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listIncidents);
router.post('/incidents', roleCheck(['guard', 'admin', 'principal']), controller.createIncident);
router.patch('/incidents/:id', roleCheck(['guard', 'admin', 'principal']), controller.updateIncident);
router.patch('/incidents/:id/acknowledge', roleCheck(['admin', 'principal']), controller.acknowledgeIncident);
router.patch('/incidents/:id/management-instruction', roleCheck(['admin', 'principal']), controller.addManagementInstruction);

// Bàn giao ca và nghiệp vụ cổng
router.get('/handovers', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listHandovers);
router.get('/receivers', guardOrSupervisor(['guard', 'admin', 'principal']), controller.listReceivers);
router.post('/handovers', roleCheck(['guard', 'admin', 'principal']), controller.createHandover);
router.patch('/handovers/:id/accept', roleCheck(['guard', 'admin', 'principal']), controller.acceptHandover);
router.post('/qr/resolve', roleCheck(['guard', 'admin', 'principal']), controller.resolveQrCode);
router.post('/pickup-otp', roleCheck(['guard', 'admin', 'principal']), controller.requestPickupOtp);
router.post('/pickup-otp/:id/verify', roleCheck(['guard', 'admin', 'principal']), controller.verifyPickupOtp);
router.get('/deliveries', roleCheck(['guard', 'admin', 'principal']), controller.listSupplierDeliveries);
router.get('/deliveries/expected-orders', roleCheck(['guard', 'admin', 'principal']), controller.listExpectedDeliveries);
router.post('/deliveries', roleCheck(['guard', 'admin', 'principal']), controller.createSupplierDelivery);
router.patch('/deliveries/:id/check-out', roleCheck(['guard', 'admin', 'principal']), controller.checkoutSupplierDelivery);
router.get('/emergency-mode', roleCheck(['guard', 'admin', 'principal', 'teacher']), controller.getEmergencyMode);
router.post('/emergency-mode', roleCheck(['guard', 'admin', 'principal']), controller.activateEmergencyMode);
router.patch('/emergency-mode/:id/resolve', guardOrSupervisor(['guard', 'admin', 'principal', 'general_supervisor']), controller.resolveEmergencyMode);
router.get('/reports', roleCheck(['admin', 'principal']), controller.getGuardReport);

// Thiết bị kiểm soát cổng (IoT / Camera / Barcode)
router.get('/devices', roleCheck(['guard', 'admin']), devices.listDevices);
router.post('/devices', roleCheck(['admin']), devices.createDevice);
router.patch('/devices/:id', roleCheck(['admin']), devices.updateDevice);
router.post('/devices/:id/rotate-token', roleCheck(['admin']), devices.rotateDeviceToken);
router.get('/device-events', roleCheck(['guard', 'admin']), devices.listEvents);
router.patch('/device-events/:id/review', roleCheck(['guard', 'admin']), devices.reviewEvent);

module.exports = router;
