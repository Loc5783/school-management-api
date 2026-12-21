const express = require('express');
const router = express.Router();
const { login, getMe, logout } = require('../controllers/schoolAuthController');
const {
  sendLoginMfaEmailCodeHandler,
  verifySuperAdminMfaLoginHandler
} = require('../../services/superAdmin2faService');
const { changeMyPassword, toggleMySchoolTwoFactor } = require('../../controllers/authController');
const {
  requestPasswordResetHandler,
  confirmPasswordResetHandler
} = require('../../services/passwordResetService');
const { getMyProfile, updateMyProfile } = require('../../controllers/personalProfileController');
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const { authLimiter } = require('../middlewares/rateLimiterMiddleware');

router.post('/login', authLimiter, login);
router.post('/forgot-password', authLimiter, requestPasswordResetHandler);
router.post('/reset-password', authLimiter, confirmPasswordResetHandler);
router.post('/mfa/send-email', authLimiter, sendLoginMfaEmailCodeHandler);
router.post('/verify-mfa', authLimiter, verifySuperAdminMfaLoginHandler);
router.get('/me', schoolAuthMiddleware, getMe);
router.get('/me/profile', schoolAuthMiddleware, getMyProfile);
router.put('/me/profile', schoolAuthMiddleware, updateMyProfile);
router.post('/me/password', schoolAuthMiddleware, authLimiter, changeMyPassword);
router.post('/me/2fa/toggle', schoolAuthMiddleware, authLimiter, toggleMySchoolTwoFactor);
router.post('/logout', schoolAuthMiddleware, logout);


// Public registration is disabled
router.post('/register', (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Chức năng tự đăng ký tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ nhà trường để được cấp tài khoản.'
  });
});

router.get('/registration-classrooms', (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Chức năng tự đăng ký tài khoản đã bị vô hiệu hóa.'
  });
});

module.exports = router;
