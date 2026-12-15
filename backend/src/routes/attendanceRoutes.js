const express = require('express');
const {
    createAttendance,
    automaticCheckIn,
    createBulkAttendance,
    getAttendanceByStudent,
    getAttendanceByClass,
    updateAttendance,
    deleteAttendance,
    createLeaveRequest,
    getLeaveRequests,
    reviewLeaveRequest,
    cancelLeaveRequest,
    getAbsenceReport,
    getDailyClassAttendanceOverview
} = require('../controllers/attendanceController');
const {
    pingWebhook,
    handleWebhook,
    getWebhookLogs,
    getWebhookLogById
} = require('../controllers/timekeepingWebhookController');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { requireSecurityGuardForGateAndPickup } = require('../middlewares/subRoleAccessMiddleware');
const webhookTestAuth = require('../middlewares/webhookTestAuthMiddleware');
const { deviceIngestLimiter } = require('../saas/middlewares/rateLimiterMiddleware');

const router = express.Router();

const rawWebhookBody = express.raw({ type: '*/*', limit: '10mb' });

// NOTE: Đặt các route nhận tín hiệu từ phần cứng Hikvision TRƯỚC `router.use(auth)`, nhưng khóa đọc `/webhook/logs` sau `auth`
router.get('/webhook', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/webhook/:schoolCode', deviceIngestLimiter, (req, res, next) => {
    if (String(req.params.schoolCode || '').toLowerCase() === 'logs') return next();
    return webhookTestAuth(req, res, () => pingWebhook(req, res, next));
});
router.post('/webhook', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/webhook/token/:token/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/webhook/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);

// Tất cả các route nghiệp vụ bên dưới đều yêu cầu xác thực người dùng
router.use(auth);
router.get('/webhook/logs', roleCheck(['admin', 'principal', 'hr']), getWebhookLogs);
router.get('/webhook/logs/:id', roleCheck(['admin', 'principal', 'hr']), getWebhookLogById);

// Điểm danh (Hiệu trưởng / Ban giám hiệu được phép ghi nhận/cập nhật điểm danh toàn trường)
router.post('/', roleCheck(['teacher', 'admin', 'principal']), createAttendance);
router.post('/bulk', roleCheck(['teacher', 'admin', 'principal']), createBulkAttendance);
router.post('/check-in', roleCheck(['teacher', 'admin', 'principal', 'guard', 'hr']), requireSecurityGuardForGateAndPickup, automaticCheckIn);

// Đơn xin nghỉ và báo cáo vắng mặt. Các kiểm tra liên kết phụ huynh/lớp giáo
// viên tiếp tục nằm ở controller để không tin tưởng riêng vào giao diện.
router.post('/leave-requests', roleCheck(['parent']), createLeaveRequest);
router.get('/leave-requests', roleCheck(['parent', 'teacher', 'admin', 'principal']), getLeaveRequests);
router.patch('/leave-requests/:id/review', roleCheck(['admin', 'principal', 'teacher']), reviewLeaveRequest);
router.patch('/leave-requests/:id/cancel', roleCheck(['parent']), cancelLeaveRequest);
router.get('/reports/absence', roleCheck(['teacher', 'admin', 'principal']), getAbsenceReport);
router.get('/reports/daily-overview', roleCheck(['teacher', 'admin', 'principal']), getDailyClassAttendanceOverview);

// Xem danh sách
router.get('/student/:studentId', roleCheck(['parent', 'teacher', 'admin', 'principal']), getAttendanceByStudent);
router.get('/class/:classroomId', roleCheck(['parent', 'teacher', 'admin', 'principal']), getAttendanceByClass);

// Giáo viên chỉ được cập nhật bản ghi thuộc lớp được phân công (controller kiểm tra scope).
// Xóa chỉ dành cho admin để tránh mất lịch sử điểm danh.
router.put('/:id', roleCheck(['admin', 'principal', 'teacher']), updateAttendance);
router.delete('/:id', roleCheck(['admin']), deleteAttendance);

module.exports = router;
