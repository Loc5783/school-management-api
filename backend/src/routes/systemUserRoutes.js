const express = require('express');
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
} = require('../controllers/systemUserController');
const {
  listCampuses,
  createCampus,
  updateCampus,
  updateCurrentSchoolInfo,
  deleteCampus
} = require('../controllers/campusController');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');

const router = express.Router();

router.use(auth);
router.use(require('../middlewares/hrAccessAuditMiddleware')('accounts'));

// Quản lý Thông tin trường & Phân hiệu / Cơ sở (khớp schoolSystemUserRoutes.js)
router.get('/campuses', roleCheck(['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard']), listCampuses);
router.post('/campuses', roleCheck(['admin']), createCampus);
router.put('/campuses/:campusCode', roleCheck(['admin']), updateCampus);
router.delete('/campuses/:campusCode', roleCheck(['admin']), deleteCampus);
router.put('/school-info', roleCheck(['admin']), updateCurrentSchoolInfo);

// Quản lý & tự động cấp tài khoản Phụ huynh từ danh sách Học sinh (bỏ bước chờ duyệt thủ công)
router.get('/parents/auto-sync-preview', roleCheck(['admin', 'principal']), previewAutoSyncParentAccounts);
router.post('/parents/auto-sync', roleCheck(['admin', 'principal']), autoSyncParentAccounts);
router.get('/parents', roleCheck(['admin']), listParents);
router.post('/parents', roleCheck(['admin']), createParentAccount);
router.patch('/parents/:id/students', roleCheck(['admin']), linkParentStudents);
router.patch('/parents/:id/status', roleCheck(['admin']), updateParentStatus);
// HR được quản lý tài khoản nhân sự nhưng không được tạo/sửa tài khoản Hiệu trưởng.
router.get('/accounts/check-availability', roleCheck(['admin', 'hr']), checkAccountAvailability);
router.get('/accounts/handover-slips', roleCheck(['admin', 'hr']), listAccountHandoverSlips);
router.patch('/accounts/handover-slips/delivered', roleCheck(['admin', 'hr']), markHandoverSlipsDelivered);
router.patch('/accounts/handover-slips/:id/delivered', roleCheck(['admin', 'hr']), markHandoverSlipsDelivered);
router.post('/accounts/handover-slips/:id/reissue-password', roleCheck(['admin', 'hr']), reissueHandoverPassword);
router.get('/accounts', roleCheck(['admin', 'hr']), listInternalAccounts);
router.post('/accounts', roleCheck(['admin', 'hr']), createInternalAccount);
router.get('/accounts/:id/impact', roleCheck(['admin', 'hr']), getInternalAccountImpact);
router.patch('/accounts/:id/access', roleCheck(['admin', 'hr']), changeInternalAccountAccess);
router.patch('/accounts/:id', roleCheck(['admin', 'hr']), updateInternalAccount);
router.patch('/accounts/:id/role', roleCheck(['admin', 'hr']), updateInternalAccountRole);
router.delete('/accounts/:id', roleCheck(['admin', 'hr']), deactivateInternalAccount);

module.exports = router;
