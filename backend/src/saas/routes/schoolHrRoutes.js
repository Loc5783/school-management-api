const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const { rejectVicePrincipalFinance } = require('../../middlewares/subRoleAccessMiddleware');
const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');
const hrAccessAudit = require('../../middlewares/hrAccessAuditMiddleware');
const hrController = require('../../controllers/hrController');
const hrAuditController = require('../../controllers/hrAuditController');
const staffingController = require('../../controllers/staffingController');
const internalCommunicationController = require('../../controllers/internalCommunicationController');
const financeExcelController = require('../../controllers/financeExcelController');
const accountingPeriodOpen = require('../../middlewares/accountingPeriodOpenMiddleware');
const { getRequestSaasMode, isHrAllowed, isFinanceAllowed } = require('../utils/saasMode');

// Defense-in-depth: HR module is strictly allowed in phase1d only
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isHrAllowed(saasMode)) {
    return next('router');
  }
  next();
});

// Explicitly gate unapproved HR submodules so they cleanly fall through to tenantFeatureGate (501)
const UNAPPROVED_HR_PREFIXES = [
  '/personal-requests',
  '/credentials',
  '/development',
  '/handover',
  '/handovers',
  '/reports'
];

router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isFinanceAllowed(saasMode)) {
    if (
      req.path.startsWith('/payroll')
      || req.path.startsWith('/my-payroll')
      || req.path.startsWith('/internal')
      || req.path.startsWith('/audit')
      || req.path.includes('/media')
    ) {
      return next('router');
    }
  }
  if (UNAPPROVED_HR_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return next('router');
  }
  next();
});

// Retired recruitment and onboarding endpoints (HTTP 410 Gone)
const retiredRecruitmentHandler = (req, res) => {
  return res.status(410).json({
    success: false,
    message: 'Chức năng tuyển dụng và tiếp nhận nhân sự đã chính thức ngừng hoạt động theo quy định của nhà trường.'
  });
};
router.use('/recruitment', retiredRecruitmentHandler);
router.retiredRecruitmentHandler = retiredRecruitmentHandler;

// Common middleware chain: School auth -> HR access audit
router.use(schoolAuthMiddleware);
router.use(hrAccessAudit('hr'));

// 1. Departments (3 endpoints)
router.get('/departments', roleCheck(['admin', 'principal', 'accountant', 'hr']), hrController.getDepartments);
router.post('/departments', roleCheck(['admin']), hrController.createDepartment);
router.put('/departments/:id', roleCheck(['admin']), hrController.updateDepartment);

// 2. Staff Accounts (2 endpoints)
router.get('/staff-accounts', roleCheck(['admin', 'principal', 'hr']), hrController.getStaffAccounts);
router.post('/staff-accounts/sync', roleCheck(['admin', 'hr']), hrController.syncStaffAccounts);

// 3. Employees & HR Multimedia (11 endpoints)
router.post('/sensitive-access-log', roleCheck(['admin', 'principal', 'hr']), hrController.logSensitiveHrAccess);
router.post('/employees/merge-duplicates', roleCheck(['admin', 'principal', 'hr']), hrController.mergeDuplicateEmployees);
router.get('/employees', roleCheck(['admin', 'principal', 'hr']), hrController.getEmployees);
router.get('/employees/:id/history', roleCheck(['admin', 'principal', 'hr']), hrController.getEmployeeHistory);
router.post('/employees/:id/media', roleCheck(['admin', 'hr']), hrController.uploadEmployeeMediaMiddleware, hrController.addEmployeeMedia);
router.get('/employees/:id/media/:mediaId/file', roleCheck(['admin', 'principal', 'hr', 'accountant', 'teacher', 'chef', 'guard']), hrController.getEmployeeMediaFile);
router.delete('/employees/:id/media/:mediaId', roleCheck(['admin', 'hr']), hrController.deleteEmployeeMedia);
router.get('/employees/:id', roleCheck(['admin', 'principal', 'hr']), hrController.getEmployeeById);
router.post('/employees', roleCheck(['admin', 'hr']), hrController.createEmployee);
router.put('/employees/:id', roleCheck(['admin', 'hr']), hrController.updateEmployee);
router.delete('/employees/:id', roleCheck(['admin', 'hr']), hrController.deleteEmployee);

// 4. Staffing & Shifts (8 endpoints + classroom assign-staff alias)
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

router.get('/staffing/timetable', roleCheck(['admin', 'principal', 'hr']), staffingController.getTimetable);
router.get('/staffing', roleCheck(['admin', 'principal', 'hr']), staffingController.getStaffing);
router.get('/my-staffing', roleCheck(['admin', 'principal', 'teacher', 'chef', 'guard', 'accountant', 'hr']), staffingController.getMyStaffing);
router.put('/staffing/classrooms/:id', allowClassroomStaffAssigners, staffingController.assignClassroomStaff);
router.post('/staffing/classrooms/:id', allowClassroomStaffAssigners, staffingController.assignClassroomStaff);
router.post('/classrooms/:id/assign-staff', allowClassroomStaffAssigners, staffingController.assignClassroomStaff);
router.put('/classrooms/:id/assign-staff', allowClassroomStaffAssigners, staffingController.assignClassroomStaff);
router.post('/staffing/shifts', roleCheck(['admin', 'hr']), staffingController.createShift);
router.delete('/staffing/shifts/:id', roleCheck(['admin', 'hr']), staffingController.cancelShift);
router.post('/staffing/replacements', roleCheck(['admin', 'hr']), staffingController.createReplacement);
router.delete('/staffing/replacements/:id', roleCheck(['admin', 'hr']), staffingController.cancelReplacement);

// 5. Leave Requests (5 endpoints)
router.post('/leave-requests', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), hrController.createLeaveRequest);
router.get('/my-leave-requests', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), hrController.getMyLeaveRequests);
router.get('/leave-requests/overview', roleCheck(['admin', 'principal', 'hr']), hrController.getLeaveOverview);
router.get('/leave-requests', roleCheck(['admin', 'principal', 'hr']), hrController.getLeaveRequests);
router.patch('/leave-requests/:id/review', roleCheck(['admin', 'principal', 'hr']), hrController.processLeaveRequest);

// 6. Payroll (7 endpoints — Tách bạch rõ: Kế toán tính & chi trả, Hiệu trưởng phê duyệt; HR tuyệt đối không xem/lập bảng tính lương)
router.post('/payroll/generate', roleCheck(['admin', 'accountant']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayrollBody, hrController.generateMonthlyPayroll);
router.get('/my-payroll', roleCheck(['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']), hrController.getMyPayroll);
router.get('/payroll/export', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, financeExcelController.exportPayroll);
router.get('/payroll', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, hrController.getPayrollByMonth);
router.patch('/payroll/:id/status', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, accountingPeriodOpen.byPayrollPaidDate, hrController.updatePayrollStatus);
router.patch('/payroll/:id/reopen', roleCheck(['admin', 'principal']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, hrController.reopenConfirmedPayroll);
router.patch('/payroll/:id/adjustments', roleCheck(['admin', 'accountant']), rejectVicePrincipalFinance, accountingPeriodOpen.byPayroll, hrController.updatePayrollAdjustment);

// 7. Internal Communication / Staff Notices & Timesheets (7 endpoints)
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

router.get('/internal', internalNoticeAccess, internalCommunicationController.overview);
router.post('/internal/announcements', internalNoticeAccess, internalCommunicationController.sendAnnouncement);
router.get('/internal/announcements/:id/receipts', roleCheck(['admin', 'principal', 'hr']), internalCommunicationController.getAnnouncementReceipts);
router.get('/internal/my-announcements', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internalCommunicationController.myAnnouncements);
router.post('/internal/timesheets', roleCheck(['admin', 'hr']), internalCommunicationController.publishTimesheet);
router.get('/internal/my-timesheets', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internalCommunicationController.myTimesheets);
router.patch('/internal/timesheets/:id/respond', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), internalCommunicationController.respondTimesheet);

// 8. HR Access & Change Audit Journal (Tenant-scoped in controller)
router.get('/audit/options', roleCheck(['admin', 'principal', 'hr']), hrAuditController.options);
router.get('/audit', roleCheck(['admin', 'principal', 'hr']), hrAuditController.list);
router.get('/audit/:source/:id', roleCheck(['admin', 'principal', 'hr']), hrAuditController.detail);

// Catch-all: Any unhandled sub-route in /hr falls through to tenantFeatureGate (501)
router.use((req, res, next) => {
  return next('router');
});

module.exports = router;
