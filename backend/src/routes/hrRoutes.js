const express = require('express');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { rejectVicePrincipalFinance } = require('../middlewares/subRoleAccessMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');
const controller = require('../controllers/hrController');
const staffing = require('../controllers/staffingController');
const credentials = require('../controllers/credentialController');
const development = require('../controllers/staffDevelopmentController');
const handover = require('../controllers/staffHandoverController');
const internal = require('../controllers/internalCommunicationController');
const reports = require('../controllers/hrReportController');
const personal = require('../controllers/staffPersonalRequestController');
const accountingPeriodOpen = require('../middlewares/accountingPeriodOpenMiddleware');
const router = express.Router();
router.use(auth);
router.use(require('../middlewares/hrAccessAuditMiddleware')('hr'));
const journal = require('../controllers/hrAuditController');
const journalRoles = roleCheck(['admin', 'principal', 'hr']);
router.get('/audit/options', journalRoles, journal.options);
router.get('/audit', journalRoles, journal.list);
router.get('/audit/:source/:id', journalRoles, journal.detail);
router.post('/sensitive-access-log', roleCheck(['admin', 'principal', 'hr']), controller.logSensitiveHrAccess);
const staffRoles = ['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard'];
router.get('/personal-requests/context', roleCheck(staffRoles), personal.context);
router.get('/personal-requests/mine', roleCheck(staffRoles), personal.myRequests);
router.post('/personal-requests', roleCheck(staffRoles), personal.create);
router.get('/personal-requests', roleCheck(['admin', 'principal', 'hr', 'accountant']), personal.management);
router.get('/personal-requests/:id', roleCheck(staffRoles), personal.detail);
router.patch('/personal-requests/:id/cancel', roleCheck(staffRoles), personal.cancel);
router.patch('/personal-requests/:id/process', roleCheck(['admin', 'hr', 'accountant']), personal.processRequest);
router.get('/reports', roleCheck(['admin', 'principal', 'hr']), reports.overview);
router.get('/reports/export', roleCheck(['admin', 'principal', 'hr']), reports.exportCsv);

const internalNoticeAccess = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }
    if (['admin', 'principal', 'hr'].includes(req.user.role)) {
      return next();
    }
    if (await hasSchoolWideReadAccessAsync(req.user, req)) {
      return next();
    }
    return res.status(403).json({ message: 'Bạn không có quyền thực hiện hành động này' });
  } catch (err) {
    return next(err);
  }
};

router.get('/internal', internalNoticeAccess, internal.overview);
router.post('/internal/announcements', internalNoticeAccess, internal.sendAnnouncement);
router.get('/internal/announcements/:id/receipts', roleCheck(['admin', 'principal', 'hr']), internal.getAnnouncementReceipts);
router.get('/internal/my-announcements', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internal.myAnnouncements);
router.post('/internal/timesheets', roleCheck(['admin', 'hr']), internal.publishTimesheet);
router.get('/internal/my-timesheets', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internal.myTimesheets);
router.patch('/internal/timesheets/:id/respond', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internal.respondTimesheet);

router.get('/handovers', roleCheck(['admin', 'principal', 'hr']), handover.overview);
router.get('/my-handovers', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), handover.myHandovers);
router.post('/handovers', roleCheck(['admin', 'hr']), handover.create);
router.post('/handovers/:id/items', roleCheck(['admin', 'hr']), handover.addItem);
router.patch('/handovers/:id/items/:itemId/acknowledge', roleCheck(['admin', 'hr', 'teacher', 'accountant', 'chef', 'guard']), handover.acknowledge);
router.patch('/handovers/:id/schedule', roleCheck(['admin', 'hr']), handover.schedule);
router.patch('/handovers/:id/cancel', roleCheck(['admin', 'hr']), handover.cancel);

router.get('/development', roleCheck(['admin', 'principal', 'hr']), development.overview);
router.post('/development/training', roleCheck(['admin', 'hr']), development.saveTraining);
router.put('/development/training/:id', roleCheck(['admin', 'hr']), development.saveTraining);
router.patch('/development/training/:id/participants/:employeeId', roleCheck(['admin', 'hr']), development.recordTraining);
router.patch('/development/training/:id/finish', roleCheck(['admin', 'hr']), development.finishTraining);
router.patch('/development/training/:id/cancel', roleCheck(['admin', 'hr']), development.cancelTraining);
router.post('/development/reviews', roleCheck(['admin', 'hr']), development.saveReview);
router.put('/development/reviews/:id', roleCheck(['admin', 'hr']), development.saveReview);
router.get('/development/professional-reviews', roleCheck(['teacher', 'principal', 'admin']), development.assignedReviews);
router.patch('/development/reviews/:id/professional', roleCheck(['teacher', 'principal', 'admin']), development.reviewProfessional);
router.patch('/development/reviews/:id/finalize', roleCheck(['admin', 'hr']), development.finalizeReview);
router.patch('/development/reviews/:id/improvement', roleCheck(['admin', 'hr']), development.finishPlan);

// Retired recruitment and onboarding endpoints (HTTP 410 Gone)
const retiredRecruitmentHandler = (req, res) => {
  return res.status(410).json({
    success: false,
    message: 'Chức năng tuyển dụng và tiếp nhận nhân sự đã chính thức ngừng hoạt động theo quy định của nhà trường.'
  });
};
router.use('/recruitment', retiredRecruitmentHandler);
router.retiredRecruitmentHandler = retiredRecruitmentHandler;

router.get('/credentials/overview', roleCheck(['admin', 'principal', 'hr']), credentials.getOverview);
router.get('/credentials/requirements', roleCheck(['admin', 'principal', 'hr']), credentials.getRequirements);
router.post('/credentials/requirements', roleCheck(['admin', 'hr']), credentials.saveRequirement);
router.put('/credentials/requirements/:id', roleCheck(['admin', 'hr']), credentials.saveRequirement);
router.put('/credentials/policy', roleCheck(['admin', 'hr']), credentials.savePolicy);
router.post('/credentials/records', roleCheck(['admin', 'hr']), credentials.uploadEvidenceMiddleware, credentials.saveCredential);
router.get('/credentials/records/:id/evidence', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), credentials.getEvidenceFile);
router.patch('/credentials/records/:id/review', roleCheck(['admin', 'hr']), credentials.reviewCredential);
router.get('/credentials/records/:id/history', roleCheck(['admin', 'principal', 'hr']), credentials.getHistory);

const allowClassroomStaffAssigners = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }
    if (['admin', 'hr', 'principal'].includes(req.user.role)) {
      return next();
    }
    if (await hasSchoolWideReadAccessAsync(req.user, req)) {
      return next();
    }
    return res.status(403).json({ message: 'Bạn không có quyền thực hiện hành động này' });
  } catch (err) {
    return next(err);
  }
};

router.get('/staffing/timetable', roleCheck(['admin', 'principal', 'hr']), staffing.getTimetable);
router.get('/staffing', roleCheck(['admin', 'principal', 'hr']), staffing.getStaffing);
router.get('/my-staffing', roleCheck(['admin', 'principal', 'teacher', 'chef', 'guard', 'accountant', 'hr']), staffing.getMyStaffing);
router.put('/staffing/classrooms/:id', allowClassroomStaffAssigners, staffing.assignClassroomStaff);
router.post('/staffing/classrooms/:id', allowClassroomStaffAssigners, staffing.assignClassroomStaff);
router.post('/classrooms/:id/assign-staff', allowClassroomStaffAssigners, staffing.assignClassroomStaff);
router.put('/classrooms/:id/assign-staff', allowClassroomStaffAssigners, staffing.assignClassroomStaff);
router.post('/staffing/shifts', roleCheck(['admin', 'hr']), staffing.createShift);
router.delete('/staffing/shifts/:id', roleCheck(['admin', 'hr']), staffing.cancelShift);
router.post('/staffing/replacements', roleCheck(['admin', 'hr']), staffing.createReplacement);
router.delete('/staffing/replacements/:id', roleCheck(['admin', 'hr']), staffing.cancelReplacement);

router.get('/departments', roleCheck(['admin', 'principal', 'accountant', 'hr']), controller.getDepartments);
router.post('/departments', roleCheck(['admin']), controller.createDepartment);
router.put('/departments/:id', roleCheck(['admin']), controller.updateDepartment);
router.get('/staff-accounts', roleCheck(['admin', 'principal', 'hr']), controller.getStaffAccounts);
router.post('/staff-accounts/sync', roleCheck(['admin', 'hr']), controller.syncStaffAccounts);
router.post('/employees/merge-duplicates', roleCheck(['admin', 'principal', 'hr']), controller.mergeDuplicateEmployees);
router.get('/employees', roleCheck(['admin', 'principal', 'hr']), controller.getEmployees);
router.get('/employees/:id', roleCheck(['admin', 'principal', 'hr']), controller.getEmployeeById);
router.get('/employees/:id/history', roleCheck(['admin', 'principal', 'hr']), controller.getEmployeeHistory);
router.post('/employees/:id/media', roleCheck(['admin', 'hr']), controller.uploadEmployeeMediaMiddleware, controller.addEmployeeMedia);
router.get('/employees/:id/media/:mediaId/file', roleCheck(['admin', 'principal', 'hr', 'accountant', 'teacher', 'chef', 'guard']), controller.getEmployeeMediaFile);
router.delete('/employees/:id/media/:mediaId', roleCheck(['admin', 'hr']), controller.deleteEmployeeMedia);
router.post('/employees', roleCheck(['admin', 'hr']), controller.createEmployee);
router.put('/employees/:id', roleCheck(['admin', 'hr']), controller.updateEmployee);
router.delete('/employees/:id', roleCheck(['admin', 'hr']), controller.deleteEmployee);
router.post('/leave-requests', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), controller.createLeaveRequest);
router.get('/my-leave-requests', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), controller.getMyLeaveRequests);
router.get('/leave-requests/overview', roleCheck(['admin', 'principal', 'hr']), controller.getLeaveOverview);
router.get('/leave-requests', roleCheck(['admin', 'principal', 'hr']), controller.getLeaveRequests);
router.patch('/leave-requests/:id/review', roleCheck(['admin', 'principal', 'hr']), controller.processLeaveRequest);
router.post('/payroll/generate', roleCheck(['admin', 'hr']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayrollBody, controller.generateMonthlyPayroll);
router.get('/my-payroll', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), controller.getMyPayroll);
router.get('/payroll', roleCheck(['admin', 'principal', 'accountant', 'hr']), rejectVicePrincipalFinance, controller.getPayrollByMonth);
router.get('/payroll/export', roleCheck(['admin', 'principal', 'accountant', 'hr']), rejectVicePrincipalFinance, require('../controllers/financeExcelController').exportPayroll);
router.patch('/payroll/:id/status', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, accountingPeriodOpen.byPayrollPaidDate, controller.updatePayrollStatus);
router.patch('/payroll/:id/reopen', roleCheck(['admin', 'principal']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, controller.reopenConfirmedPayroll);
router.patch('/payroll/:id/adjustments', roleCheck(['admin', 'accountant']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, controller.updatePayrollAdjustment);
module.exports = router;
