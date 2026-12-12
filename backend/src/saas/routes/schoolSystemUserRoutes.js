const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const hrAccessAudit = require('../../middlewares/hrAccessAuditMiddleware');
const {
  createParentAccount,
  linkParentStudents,
  listParents,
  updateParentStatus,
  previewAutoSyncParentAccounts,
  autoSyncParentAccounts,
  listInternalAccounts,
  checkAccountAvailability,
  createInternalAccount,
  updateInternalAccountRole,
  updateInternalAccount,
  deactivateInternalAccount,
  getInternalAccountImpact,
  changeInternalAccountAccess,
  listAccountHandoverSlips,
  markHandoverSlipsDelivered,
  reissueHandoverPassword
} = require('../../controllers/systemUserController');
const {
  listCampuses,
  createCampus,
  updateCampus,
  updateCurrentSchoolInfo,
  deleteCampus
} = require('../../controllers/campusController');
const { getRequestSaasMode, isHrAllowed, isFinanceAllowed } = require('../utils/saasMode');

// Defense-in-depth: Internal Accounts module is strictly allowed in phase1d and phase1e
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isHrAllowed(saasMode)) {
    return next('router');
  }
  next();
});

// Gate /parents and /campuses to phase1e (isFinanceAllowed) so phase1d contract tests stay untouched
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (req.path.startsWith('/parents') || req.path.startsWith('/campuses') || req.path.startsWith('/school-info')) {
    return isFinanceAllowed(saasMode) ? next() : next('router');
  }
  if (!req.path.startsWith('/accounts')) {
    return next('router');
  }
  next();
});

// Common middleware chain: School auth -> HR access audit
router.use(schoolAuthMiddleware);
router.use(hrAccessAudit('accounts'));

// School Info & Campus (Phân hiệu / Cơ sở) Management Endpoints
// Cho phép toàn bộ nhân sự nội bộ đọc danh sách phân hiệu của chính trường mình để hiển thị bộ lọc phân hiệu (CampusFilterBar);
// các thao tác ghi (tạo/sửa/xóa phân hiệu & thông tin trường) vẫn giữ chặt quyền `admin`.
router.get('/campuses', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), listCampuses);
router.post('/campuses', roleCheck(['admin']), createCampus);
router.put('/campuses/:campusCode', roleCheck(['admin']), updateCampus);
router.delete('/campuses/:campusCode', roleCheck(['admin']), deleteCampus);
router.put('/school-info', roleCheck(['admin']), updateCurrentSchoolInfo);

// Parent Account Management & Auto-Provisioning Endpoints (Tenant-isolated)
router.get('/parents/auto-sync-preview', roleCheck(['admin', 'principal']), previewAutoSyncParentAccounts);
router.post('/parents/auto-sync', roleCheck(['admin', 'principal']), autoSyncParentAccounts);
router.get('/parents', roleCheck(['admin']), listParents);
router.post('/parents', roleCheck(['admin']), createParentAccount);
router.patch('/parents/:id/students', roleCheck(['admin']), linkParentStudents);
router.patch('/parents/:id/status', roleCheck(['admin']), updateParentStatus);

// 5 Approved Internal Account Endpoints from Phase 1D.2
// Admin and HR roles only (HR cannot modify principal/admin hierarchy as enforced in controller)
router.get('/accounts/check-availability', roleCheck(['admin', 'hr']), checkAccountAvailability);
router.get('/accounts/handover-slips', roleCheck(['admin', 'hr']), listAccountHandoverSlips);
router.patch('/accounts/handover-slips/delivered', roleCheck(['admin', 'hr']), markHandoverSlipsDelivered);
router.patch('/accounts/handover-slips/:id/delivered', roleCheck(['admin', 'hr']), markHandoverSlipsDelivered);
router.post('/accounts/handover-slips/:id/reissue-password', roleCheck(['admin', 'hr']), reissueHandoverPassword);
router.get('/accounts', roleCheck(['admin', 'hr']), listInternalAccounts);
router.post('/accounts', roleCheck(['admin', 'hr']), createInternalAccount);
router.patch('/accounts/:id/role', roleCheck(['admin', 'hr']), updateInternalAccountRole);
router.get('/accounts/:id/impact', roleCheck(['admin', 'hr']), getInternalAccountImpact);
router.patch('/accounts/:id/access', roleCheck(['admin', 'hr']), changeInternalAccountAccess);
router.patch('/accounts/:id', roleCheck(['admin', 'hr']), updateInternalAccount);
router.delete('/accounts/:id', roleCheck(['admin', 'hr']), deactivateInternalAccount);

module.exports = router;
