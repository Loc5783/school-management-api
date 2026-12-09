const express = require('express');
const { register, login, getMe, getRegistrationClassrooms, changeMyPassword } = require('../controllers/authController');
const { getMyProfile, updateMyProfile } = require('../controllers/personalProfileController');
const auth = require('../middlewares/authMiddleware');
const rateLimit = require('express-rate-limit');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Có quá nhiều lần thử. Vui lòng thử lại sau 15 phút.' }
});

router.post('/register', authLimiter, register);
router.get('/registration-classrooms', getRegistrationClassrooms);
router.post('/login', authLimiter, login);
router.get('/me', auth, getMe);
router.get('/me/profile', auth, getMyProfile);
router.put('/me/profile', auth, updateMyProfile);
router.post('/me/password', auth, authLimiter, changeMyPassword);

module.exports = router;
