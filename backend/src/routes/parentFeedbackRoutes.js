const express = require('express'); const auth = require('../middlewares/authMiddleware'); const roleCheck = require('../middlewares/roleCheckMiddleware'); const controller = require('../controllers/parentFeedbackController');
const router = express.Router(); router.use(auth);
router.post('/', roleCheck(['parent']), controller.createFeedback);
router.get('/', roleCheck(['parent', 'admin', 'principal']), controller.listFeedback);
router.patch('/:id/respond', roleCheck(['admin', 'principal']), controller.respondFeedback);
router.put('/:id/respond', roleCheck(['admin', 'principal']), controller.respondFeedback);
module.exports = router;
